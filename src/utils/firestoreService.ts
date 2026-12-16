import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AppMode,
  CanvasItem,
  GlobalPoolSummary,
  PoolBufferEntry,
  RecentSearchEntry,
  SavedCloudNote,
  SupportedLanguageCode,
  WorkspaceExportTarget,
} from '../types/search';
import {
  buildHourlyRankingFromBuffer,
  normalizeSearchQuery,
  ONE_HOUR_MS,
  rankPersonalSearches,
  sanitizeRecentEntryId,
  upsertPoolBufferEntries,
} from './recentRanking';

function timestampToMs(val: unknown, fallbackMs: number = Date.now()): number {
  if (!val) return fallbackMs;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return fallbackMs;
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function clampStringArray(val: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => clampString(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export async function upsertUserProfileToFirestore(
  user: User,
  preferredLanguage: SupportedLanguageCode
): Promise<void> {
  if (!user?.uid || !user.emailVerified) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const displayName = clampString(user.displayName || 'Axovara User', 120);
    const email = clampString(user.email || '', 200);
    const photoURL = clampString(user.photoURL || '', 500);
    if (!email || email.length < 3) return;

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        preferredLanguage,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        preferredLanguage,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchGlobalRankingAndPoolFromFirestore(): Promise<{
  items: RecentSearchEntry[];
  updatedAt: string;
  nextRefreshAt: string;
  poolStats: GlobalPoolSummary | null;
} | null> {
  const rankingPath = 'globalRankings/current';
  const poolPath = 'globalSearchPool/buffer';
  try {
    const [rankingSnap, poolSnap] = await Promise.all([
      getDoc(doc(db, 'globalRankings', 'current')),
      getDoc(doc(db, 'globalSearchPool', 'buffer')),
    ]);

    const poolData = poolSnap.exists() ? poolSnap.data() : null;
    const windowStartedMs = poolData
      ? timestampToMs(poolData.windowStartedAt, Date.now())
      : Date.now();
    const poolStats: GlobalPoolSummary | null = poolData
      ? {
          totalSearches: Math.max(0, Number(poolData.totalSearches) || 0),
          entryCount: Array.isArray(poolData.entries) ? poolData.entries.length : 0,
          windowStartedAt: new Date(windowStartedMs).toISOString(),
          nextResetAt: new Date(windowStartedMs + ONE_HOUR_MS).toISOString(),
          resetCount: Math.max(0, Number(poolData.resetCount) || 0),
          source: 'firestore',
        }
      : null;

    if (!rankingSnap.exists()) {
      return poolStats
        ? {
            items: [],
            updatedAt: poolStats.windowStartedAt,
            nextRefreshAt: poolStats.nextResetAt,
            poolStats,
          }
        : null;
    }

    const rData = rankingSnap.data();
    const updatedAtMs = timestampToMs(rData.updatedAt, Date.now());
    const nextRefreshAtMs = Number(rData.nextRefreshAtMs) || updatedAtMs + ONE_HOUR_MS;
    const rawItems = Array.isArray(rData.items) ? rData.items : [];
    const items: RecentSearchEntry[] = rawItems
      .filter((it: any) => it && typeof it.query === 'string' && it.query.trim())
      .map((it: any, idx: number) => ({
        id: clampString(it.id || `glob-${idx}`, 64),
        query: clampString(it.query, 300),
        category: clampString(it.category || 'Web調査', 80),
        searchedAt: clampString(it.searchedAt || new Date(updatedAtMs).toISOString(), 40),
        hitCount: Math.max(1, Math.trunc(Number(it.hitCount) || 1)),
        summaryHint: clampString(it.summaryHint || '', 300),
        mode:
          it.mode === 'pictures' || it.mode === 'words' || it.mode === 'sites'
            ? it.mode
            : 'research',
      }));

    return {
      items,
      updatedAt: new Date(updatedAtMs).toISOString(),
      nextRefreshAt: new Date(nextRefreshAtMs).toISOString(),
      poolStats,
    };
  } catch (error) {
    console.warn('[Firestore] Failed to read global ranking/pool:', error);
    return null;
  }
}

/**
 * Accumulates a user's search into Firestore `globalSearchPool/buffer`.
 * If 1 hour has elapsed since `windowStartedAt`, atomically rolls up the ranking
 * into `globalRankings/current` and resets `globalSearchPool/buffer` in the same transaction.
 */
export async function recordSearchInFirestorePool(
  user: User,
  hit: {
    query: string;
    category: string;
    summaryHint: string;
    mode: AppMode;
  },
  fallbackItems: RecentSearchEntry[] = []
): Promise<{ rolledUp: boolean; totalSearches: number }> {
  if (!user?.uid || !user.emailVerified) {
    return { rolledUp: false, totalSearches: 0 };
  }
  const poolRef = doc(db, 'globalSearchPool', 'buffer');
  const rankingRef = doc(db, 'globalRankings', 'current');
  const path = 'globalSearchPool/buffer';

  try {
    let rolledUp = false;
    let totalSearchesOut = 0;

    await runTransaction(db, async (tx) => {
      const poolSnap = await tx.get(poolRef);
      const rankingSnap = await tx.get(rankingRef);
      const nowMs = Math.trunc(Date.now());

      if (!poolSnap.exists()) {
        const nextEntries = upsertPoolBufferEntries([], { ...hit, searchedAtMs: nowMs }, 30);
        totalSearchesOut = 1;

        if (!rankingSnap.exists() && fallbackItems.length > 0) {
          // Initialize both pool and current ranking snapshot atomically on first setup
          tx.set(rankingRef, {
            updatedAt: serverTimestamp(),
            nextRefreshAtMs: nowMs + ONE_HOUR_MS,
            totalSearchesLastHour: 1,
            resetCount: 0,
            updatedByUid: user.uid,
            items: buildHourlyRankingFromBuffer(nextEntries, fallbackItems, 10).map((it) => ({
              id: clampString(it.id, 64),
              query: clampString(it.query, 300),
              category: clampString(it.category, 80),
              searchedAt: clampString(it.searchedAt, 40),
              hitCount: Math.max(1, Math.trunc(it.hitCount || 1)),
              summaryHint: clampString(it.summaryHint, 300),
              mode: it.mode || 'research',
            })),
          });
          tx.set(poolRef, {
            windowStartedAt: serverTimestamp(),
            lastUpdatedAt: serverTimestamp(),
            lastWriterUid: user.uid,
            totalSearches: 0,
            resetCount: 0,
            entries: [],
          });
          rolledUp = true;
          totalSearchesOut = 0;
        } else {
          tx.set(poolRef, {
            windowStartedAt: serverTimestamp(),
            lastUpdatedAt: serverTimestamp(),
            lastWriterUid: user.uid,
            totalSearches: 1,
            resetCount: 0,
            entries: nextEntries,
          });
        }
        return;
      }

      const poolData = poolSnap.data();
      const windowStartedMs = timestampToMs(poolData.windowStartedAt, nowMs);
      const existingEntries: PoolBufferEntry[] = Array.isArray(poolData.entries)
        ? poolData.entries
        : [];
      const currentResetCount = Math.max(0, Math.trunc(Number(poolData.resetCount) || 0));
      const updatedEntries = upsertPoolBufferEntries(
        existingEntries,
        { ...hit, searchedAtMs: nowMs },
        30
      );
      const nextTotal = Math.max(0, Math.trunc(Number(poolData.totalSearches) || 0)) + 1;

      if (nowMs - windowStartedMs >= ONE_HOUR_MS) {
        // 1 hour elapsed -> update globalRankings/current & reset globalSearchPool/buffer atomically
        const existingRankingItems =
          rankingSnap.exists() && Array.isArray(rankingSnap.data().items)
            ? (rankingSnap.data().items as RecentSearchEntry[])
            : fallbackItems;
        const rankedItems = buildHourlyRankingFromBuffer(
          updatedEntries,
          existingRankingItems,
          10
        ).map((it) => ({
          id: clampString(it.id, 64),
          query: clampString(it.query, 300),
          category: clampString(it.category, 80),
          searchedAt: clampString(it.searchedAt, 40),
          hitCount: Math.max(1, Math.trunc(it.hitCount || 1)),
          summaryHint: clampString(it.summaryHint, 300),
          mode: it.mode || 'research',
        }));

        const nextResetCount = currentResetCount + 1;
        tx.set(rankingRef, {
          updatedAt: serverTimestamp(),
          nextRefreshAtMs: nowMs + ONE_HOUR_MS,
          totalSearchesLastHour: nextTotal,
          resetCount: nextResetCount,
          updatedByUid: user.uid,
          items: rankedItems,
        });
        tx.update(poolRef, {
          windowStartedAt: serverTimestamp(),
          lastUpdatedAt: serverTimestamp(),
          lastWriterUid: user.uid,
          totalSearches: 0,
          resetCount: nextResetCount,
          entries: [],
        });
        rolledUp = true;
        totalSearchesOut = 0;
      } else {
        tx.update(poolRef, {
          lastUpdatedAt: serverTimestamp(),
          lastWriterUid: user.uid,
          totalSearches: nextTotal,
          entries: updatedEntries,
        });
        totalSearchesOut = nextTotal;
      }
    });

    return { rolledUp, totalSearches: totalSearchesOut };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Forces or runs the atomic hourly ranking update in Firestore `globalRankings/current`
 * and resets `globalSearchPool/buffer` back to 0 searches / empty entries.
 */
export async function rollupAndResetFirestorePool(
  user: User,
  fallbackItems: RecentSearchEntry[] = []
): Promise<{
  items: RecentSearchEntry[];
  updatedAt: string;
  nextRefreshAt: string;
  poolStats: GlobalPoolSummary;
}> {
  if (!user?.uid || !user.emailVerified) {
    throw new Error('Verified Google sign-in is required to update Firestore rankings.');
  }
  const poolRef = doc(db, 'globalSearchPool', 'buffer');
  const rankingRef = doc(db, 'globalRankings', 'current');
  const path = 'globalRankings/current';

  try {
    let resultItems: RecentSearchEntry[] = [];
    let nextResetCount = 0;
    const nowMs = Math.trunc(Date.now());

    await runTransaction(db, async (tx) => {
      const poolSnap = await tx.get(poolRef);
      const rankingSnap = await tx.get(rankingRef);
      const poolExists = poolSnap.exists();
      const poolData = poolExists ? poolSnap.data() : null;
      const bufferEntries: PoolBufferEntry[] =
        poolData && Array.isArray(poolData.entries) ? poolData.entries : [];
      const currentResetCount = poolData
        ? Math.max(0, Math.trunc(Number(poolData.resetCount) || 0))
        : 0;
      const totalSearches = poolData
        ? Math.max(0, Math.trunc(Number(poolData.totalSearches) || 0))
        : 0;

      const existingRankingItems =
        rankingSnap.exists() && Array.isArray(rankingSnap.data().items)
          ? (rankingSnap.data().items as RecentSearchEntry[])
          : fallbackItems;

      const computed = buildHourlyRankingFromBuffer(bufferEntries, existingRankingItems, 10);
      resultItems = computed;
      nextResetCount = poolExists ? currentResetCount + 1 : 0;

      const formattedForDoc = computed.map((it) => ({
        id: clampString(it.id, 64),
        query: clampString(it.query, 300),
        category: clampString(it.category, 80),
        searchedAt: clampString(it.searchedAt, 40),
        hitCount: Math.max(1, Math.trunc(it.hitCount || 1)),
        summaryHint: clampString(it.summaryHint, 300),
        mode: it.mode || 'research',
      }));

      tx.set(rankingRef, {
        updatedAt: serverTimestamp(),
        nextRefreshAtMs: nowMs + ONE_HOUR_MS,
        totalSearchesLastHour: totalSearches,
        resetCount: nextResetCount,
        updatedByUid: user.uid,
        items: formattedForDoc,
      });

      if (poolExists) {
        tx.update(poolRef, {
          windowStartedAt: serverTimestamp(),
          lastUpdatedAt: serverTimestamp(),
          lastWriterUid: user.uid,
          totalSearches: 0,
          resetCount: nextResetCount,
          entries: [],
        });
      } else {
        tx.set(poolRef, {
          windowStartedAt: serverTimestamp(),
          lastUpdatedAt: serverTimestamp(),
          lastWriterUid: user.uid,
          totalSearches: 0,
          resetCount: 0,
          entries: [],
        });
      }
    });

    const nowIso = new Date(nowMs).toISOString();
    const nextIso = new Date(nowMs + ONE_HOUR_MS).toISOString();
    return {
      items: resultItems,
      updatedAt: nowIso,
      nextRefreshAt: nextIso,
      poolStats: {
        totalSearches: 0,
        entryCount: 0,
        windowStartedAt: nowIso,
        nextResetAt: nextIso,
        resetCount: nextResetCount,
        source: 'firestore',
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertUserRecentSearchToFirestore(
  uid: string,
  entry: {
    query: string;
    category: string;
    summaryHint: string;
    mode: AppMode;
    pinned?: boolean;
  }
): Promise<void> {
  const cleanQuery = clampString(entry.query, 300);
  if (!uid || !cleanQuery) return;
  const entryId = sanitizeRecentEntryId(cleanQuery, 'me');
  const path = `users/${uid}/recentSearches/${entryId}`;
  const ref = doc(db, 'users', uid, 'recentSearches', entryId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const nowMs = Math.trunc(Date.now());
      if (!snap.exists()) {
        tx.set(ref, {
          ownerId: uid,
          query: cleanQuery,
          normalizedQuery: normalizeSearchQuery(cleanQuery).slice(0, 300),
          category: clampString(entry.category || 'Web調査', 80),
          summaryHint: clampString(entry.summaryHint || '最近の検索履歴', 300),
          mode: entry.mode || 'research',
          hitCount: 1,
          pinned: Boolean(entry.pinned),
          searchedAtMs: nowMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const prev = snap.data();
        const prevHitCount = Math.max(1, Math.trunc(Number(prev.hitCount) || 1));
        tx.update(ref, {
          query: cleanQuery,
          normalizedQuery: normalizeSearchQuery(cleanQuery).slice(0, 300),
          category: clampString(entry.category || prev.category || 'Web調査', 80),
          summaryHint: clampString(entry.summaryHint || prev.summaryHint || '', 300),
          mode: entry.mode || prev.mode || 'research',
          hitCount: Math.min(100000, prevHitCount + 1),
          pinned: entry.pinned !== undefined ? Boolean(entry.pinned) : Boolean(prev.pinned),
          searchedAtMs: nowMs,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserRecentSearchesFromFirestore(
  uid: string
): Promise<RecentSearchEntry[]> {
  if (!uid) return [];
  const path = `users/${uid}/recentSearches`;
  try {
    const q = query(
      collection(db, 'users', uid, 'recentSearches'),
      where('ownerId', '==', uid),
      orderBy('searchedAtMs', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    const list: RecentSearchEntry[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        query: clampString(data.query, 300),
        category: clampString(data.category || 'Web調査', 80),
        searchedAt: new Date(Number(data.searchedAtMs) || Date.now()).toISOString(),
        hitCount: Math.max(1, Math.trunc(Number(data.hitCount) || 1)),
        summaryHint: clampString(data.summaryHint || '', 300),
        mode:
          data.mode === 'pictures' || data.mode === 'words' || data.mode === 'sites'
            ? data.mode
            : 'research',
        pinned: Boolean(data.pinned),
      };
    });
    return rankPersonalSearches(list, 15);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function togglePinUserSearchInFirestore(
  uid: string,
  entryId: string,
  pinned: boolean
): Promise<void> {
  if (!uid || !entryId) return;
  const path = `users/${uid}/recentSearches/${entryId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'recentSearches', entryId), {
      pinned: Boolean(pinned),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserRecentSearchFromFirestore(
  uid: string,
  entryId: string
): Promise<void> {
  if (!uid || !entryId) return;
  const path = `users/${uid}/recentSearches/${entryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'recentSearches', entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncCanvasItemToFirestore(
  uid: string,
  item: CanvasItem
): Promise<void> {
  if (!uid || !item?.id) return;
  const docId = sanitizeRecentEntryId(item.id, 'cv');
  const path = `users/${uid}/canvasItems/${docId}`;
  const ref = doc(db, 'users', uid, 'canvasItems', docId);
  try {
    const snap = await getDoc(ref);
    const payload: Record<string, any> = {
      ownerId: uid,
      title: clampString(item.title || 'Untitled', 300),
      source: clampString(item.source || 'Axovara', 200),
      snippet: clampString(item.snippet || '', 1500),
      keyPoints: clampStringArray(item.keyPoints, 10, 300),
      tags: clampStringArray(item.tags, 10, 80),
      ...(item.url ? { url: clampString(item.url, 1000) } : {}),
      ...(item.imageUrl ? { imageUrl: clampString(item.imageUrl, 1000) } : {}),
      ...(item.thumbnailUrl ? { thumbnailUrl: clampString(item.thumbnailUrl, 1000) } : {}),
      itemType:
        item.itemType === 'report' || item.itemType === 'synthesis' || item.itemType === 'image'
          ? item.itemType
          : 'card',
      addedAtMs: Math.max(0, Math.trunc(item.addedAt || Date.now())),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserCanvasItemsFromFirestore(uid: string): Promise<CanvasItem[]> {
  if (!uid) return [];
  const path = `users/${uid}/canvasItems`;
  try {
    const q = query(
      collection(db, 'users', uid, 'canvasItems'),
      where('ownerId', '==', uid),
      orderBy('addedAtMs', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: clampString(data.title, 300),
        source: clampString(data.source, 200),
        snippet: clampString(data.snippet, 1500),
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints.map(String) : [],
        lens: ['all'],
        tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
        url: data.url ? String(data.url) : undefined,
        imageUrl: data.imageUrl ? String(data.imageUrl) : undefined,
        thumbnailUrl: data.thumbnailUrl ? String(data.thumbnailUrl) : undefined,
        addedAt: Number(data.addedAtMs) || Date.now(),
        itemType:
          data.itemType === 'report' || data.itemType === 'synthesis' || data.itemType === 'image'
            ? data.itemType
            : 'card',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCanvasItemFromFirestore(uid: string, itemId: string): Promise<void> {
  if (!uid || !itemId) return;
  const docId = itemId.startsWith('cv_') ? itemId : sanitizeRecentEntryId(itemId, 'cv');
  const path = `users/${uid}/canvasItems/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'canvasItems', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearUserCanvasInFirestore(uid: string): Promise<void> {
  if (!uid) return;
  const path = `users/${uid}/canvasItems`;
  try {
    const q = query(
      collection(db, 'users', uid, 'canvasItems'),
      where('ownerId', '==', uid),
      limit(40)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCloudNoteToFirestore(
  uid: string,
  note: {
    id?: string;
    title: string;
    content: string;
    query: string;
    exportTarget: WorkspaceExportTarget;
    externalUrl?: string;
  }
): Promise<SavedCloudNote> {
  const noteId =
    note.id && /^[a-zA-Z0-9_-]{1,128}$/.test(note.id)
      ? note.id
      : `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/savedNotes/${noteId}`;
  const ref = doc(db, 'users', uid, 'savedNotes', noteId);
  const nowMs = Date.now();
  const title = clampString(note.title || 'Axovara Note', 250);
  const content = clampString(note.content || '-', 10000);
  const qStr = clampString(note.query || '', 300);
  const externalUrl = clampString(note.externalUrl || '', 1000);

  try {
    await setDoc(ref, {
      ownerId: uid,
      title,
      content,
      query: qStr,
      exportTarget: note.exportTarget,
      externalUrl,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: noteId,
      title,
      content,
      query: qStr,
      exportTarget: note.exportTarget,
      externalUrl,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadUserCloudNotesFromFirestore(uid: string): Promise<SavedCloudNote[]> {
  if (!uid) return [];
  const path = `users/${uid}/savedNotes`;
  try {
    const q = query(
      collection(db, 'users', uid, 'savedNotes'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const createdAtMs = timestampToMs(data.createdAt, Date.now());
      const updatedAtMs = timestampToMs(data.updatedAt, createdAtMs);
      return {
        id: d.id,
        title: clampString(data.title, 250),
        content: clampString(data.content, 10000),
        query: clampString(data.query, 300),
        exportTarget: (data.exportTarget || 'note') as WorkspaceExportTarget,
        externalUrl: clampString(data.externalUrl, 1000),
        createdAtMs,
        updatedAtMs,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCloudNoteFromFirestore(uid: string, noteId: string): Promise<void> {
  if (!uid || !noteId) return;
  const path = `users/${uid}/savedNotes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedNotes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
