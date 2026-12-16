import { AppMode, PoolBufferEntry, RecentSearchEntry } from '../types/search';

export const ONE_HOUR_MS = 60 * 60 * 1000;

export function normalizeSearchQuery(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Generates a deterministic Firestore-safe document ID (`^[a-zA-Z0-9_-]{1,128}$`)
 * from any Unicode search query so cross-device updates map cleanly to the same doc.
 */
export function sanitizeRecentEntryId(query: string, prefix: string = 'rec'): string {
  const norm = normalizeSearchQuery(query);
  let h1 = 2166136261;
  let h2 = 33554467;
  for (let i = 0; i < norm.length; i++) {
    const code = norm.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 16777619);
    h2 ^= code + i;
    h2 = Math.imul(h2, 16777619);
  }
  const hex1 = (h1 >>> 0).toString(36);
  const hex2 = (h2 >>> 0).toString(36);
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'rec';
  return `${safePrefix}_${hex1}${hex2}`.slice(0, 64);
}

export function upsertPoolBufferEntries(
  existing: PoolBufferEntry[],
  hit: {
    query: string;
    category?: string;
    summaryHint?: string;
    mode?: AppMode;
    searchedAtMs?: number;
  },
  maxEntries: number = 30
): PoolBufferEntry[] {
  const cleanQuery = String(hit.query || '').trim().slice(0, 300);
  if (!cleanQuery) return existing;
  const norm = normalizeSearchQuery(cleanQuery).slice(0, 300);
  const nowMs = Math.trunc(hit.searchedAtMs || Date.now());
  const mode: AppMode =
    hit.mode === 'pictures' || hit.mode === 'words' || hit.mode === 'sites' ? hit.mode : 'research';

  const cloned = existing.map((e) => ({ ...e }));
  const idx = cloned.findIndex((e) => e.normalizedQuery === norm);

  if (idx >= 0) {
    cloned[idx] = {
      ...cloned[idx],
      query: cleanQuery,
      category: String(hit.category || cloned[idx].category || 'Web調査').slice(0, 80),
      summaryHint: String(hit.summaryHint || cloned[idx].summaryHint || '').slice(0, 300),
      mode,
      count: cloned[idx].count + 1,
      lastSearchedAtMs: Math.max(cloned[idx].lastSearchedAtMs || 0, nowMs),
    };
  } else {
    cloned.push({
      normalizedQuery: norm,
      query: cleanQuery,
      category: String(hit.category || 'Web調査').slice(0, 80),
      summaryHint: String(hit.summaryHint || '公式サイト・論文ベースの調査を実行').slice(0, 300),
      mode,
      count: 1,
      lastSearchedAtMs: nowMs,
    });
  }

  cloned.sort((a, b) => b.count - a.count || b.lastSearchedAtMs - a.lastSearchedAtMs);
  return cloned.slice(0, Math.max(1, maxEntries));
}

export function buildHourlyRankingFromBuffer(
  bufferEntries: PoolBufferEntry[],
  fallbackItems: RecentSearchEntry[] = [],
  maxItems: number = 10
): RecentSearchEntry[] {
  const sortedBuffer = [...bufferEntries].sort(
    (a, b) => b.count - a.count || b.lastSearchedAtMs - a.lastSearchedAtMs
  );

  const ranked: RecentSearchEntry[] = [];
  const seen = new Set<string>();

  for (const item of sortedBuffer) {
    const norm = normalizeSearchQuery(item.query);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    ranked.push({
      id: sanitizeRecentEntryId(item.query, 'glob'),
      query: item.query.slice(0, 300),
      category: (item.category || 'Web調査').slice(0, 80),
      searchedAt: new Date(item.lastSearchedAtMs || Date.now()).toISOString(),
      hitCount: Math.max(1, Math.trunc(item.count || 1)),
      summaryHint: (item.summaryHint || '直近1時間の集計ランキングより').slice(0, 300),
      mode: item.mode || 'research',
    });
    if (ranked.length >= maxItems) return ranked;
  }

  for (const fb of fallbackItems) {
    const norm = normalizeSearchQuery(fb.query);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    ranked.push({
      id: fb.id || sanitizeRecentEntryId(fb.query, 'glob'),
      query: String(fb.query || '').slice(0, 300),
      category: String(fb.category || 'Web調査').slice(0, 80),
      searchedAt: fb.searchedAt || new Date().toISOString(),
      hitCount: Math.max(1, Math.trunc(fb.hitCount || 1)),
      summaryHint: String(fb.summaryHint || '').slice(0, 300),
      mode: fb.mode || 'research',
    });
    if (ranked.length >= maxItems) break;
  }

  return ranked;
}

export function upsertPersonalSearchList(
  existing: RecentSearchEntry[],
  hit: {
    query: string;
    category?: string;
    summaryHint?: string;
    mode?: AppMode;
    searchedAt?: string;
    pinned?: boolean;
  },
  maxItems: number = 15
): RecentSearchEntry[] {
  const cleanQuery = String(hit.query || '').trim().slice(0, 300);
  if (!cleanQuery) return existing;
  const norm = normalizeSearchQuery(cleanQuery);
  const nextList = existing.map((e) => ({ ...e }));
  const idx = nextList.findIndex((e) => normalizeSearchQuery(e.query) === norm);

  if (idx >= 0) {
    const prev = nextList[idx];
    nextList[idx] = {
      ...prev,
      query: cleanQuery,
      category: String(hit.category || prev.category || 'Web調査').slice(0, 80),
      summaryHint: String(hit.summaryHint || prev.summaryHint || '').slice(0, 300),
      mode: hit.mode || prev.mode || 'research',
      searchedAt: hit.searchedAt || new Date().toISOString(),
      hitCount: Math.max(1, prev.hitCount + 1),
      pinned: hit.pinned !== undefined ? hit.pinned : Boolean(prev.pinned),
    };
  } else {
    nextList.push({
      id: sanitizeRecentEntryId(cleanQuery, 'me'),
      query: cleanQuery,
      category: String(hit.category || 'Web調査').slice(0, 80),
      searchedAt: hit.searchedAt || new Date().toISOString(),
      hitCount: 1,
      summaryHint: String(hit.summaryHint || '最近の検索履歴より').slice(0, 300),
      mode: hit.mode || 'research',
      pinned: Boolean(hit.pinned),
    });
  }

  return rankPersonalSearches(nextList, maxItems);
}

export function rankPersonalSearches(
  items: RecentSearchEntry[],
  maxItems: number = 15
): RecentSearchEntry[] {
  return [...items]
    .sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      const countDiff = (b.hitCount || 1) - (a.hitCount || 1);
      if (countDiff !== 0) return countDiff;
      return new Date(b.searchedAt || 0).getTime() - new Date(a.searchedAt || 0).getTime();
    })
    .slice(0, maxItems);
}

export function mergeAndRankPersonalSearches(
  cookieItems: RecentSearchEntry[],
  cloudItems: RecentSearchEntry[],
  maxItems: number = 15
): RecentSearchEntry[] {
  const byNorm = new Map<string, RecentSearchEntry>();

  const ingest = (entry: RecentSearchEntry, fromCloud: boolean) => {
    const clean = String(entry.query || '').trim();
    if (!clean) return;
    const norm = normalizeSearchQuery(clean);
    const existing = byNorm.get(norm);
    if (!existing) {
      byNorm.set(norm, { ...entry, query: clean });
      return;
    }
    const existingMs = new Date(existing.searchedAt || 0).getTime();
    const candidateMs = new Date(entry.searchedAt || 0).getTime();
    byNorm.set(norm, {
      ...existing,
      id: fromCloud ? entry.id : existing.id,
      query: candidateMs >= existingMs ? clean : existing.query,
      category: candidateMs >= existingMs ? entry.category || existing.category : existing.category,
      summaryHint:
        candidateMs >= existingMs ? entry.summaryHint || existing.summaryHint : existing.summaryHint,
      mode: entry.mode || existing.mode || 'research',
      hitCount: Math.max(existing.hitCount || 1, entry.hitCount || 1),
      pinned: Boolean(existing.pinned || entry.pinned),
      searchedAt:
        candidateMs >= existingMs ? entry.searchedAt : existing.searchedAt,
    });
  };

  cookieItems.forEach((it) => ingest(it, false));
  cloudItems.forEach((it) => ingest(it, true));

  return rankPersonalSearches(Array.from(byNorm.values()), maxItems);
}

export function parseRecentCookiePayload(rawCookieValue: string | undefined): RecentSearchEntry[] {
  if (!rawCookieValue || typeof rawCookieValue !== 'string') return [];
  try {
    const decoded = decodeURIComponent(rawCookieValue);
    const parsed = JSON.parse(decoded);
    if (!Array.isArray(parsed)) return [];
    const entries: RecentSearchEntry[] = [];
    for (const row of parsed) {
      if (!row || typeof row.q !== 'string' || !row.q.trim()) continue;
      entries.push({
        id: sanitizeRecentEntryId(row.q, 'me'),
        query: row.q.trim().slice(0, 200),
        category: typeof row.c === 'string' ? row.c.slice(0, 60) : 'Web調査',
        searchedAt: typeof row.t === 'number' ? new Date(row.t).toISOString() : new Date().toISOString(),
        hitCount: Math.max(1, Math.trunc(Number(row.n) || 1)),
        summaryHint: typeof row.h === 'string' ? row.h.slice(0, 120) : '',
        mode:
          row.m === 'pictures' || row.m === 'words' || row.m === 'sites' ? row.m : 'research',
        pinned: Boolean(row.p),
      });
    }
    return rankPersonalSearches(entries, 12);
  } catch {
    return [];
  }
}

export function serializeRecentCookiePayload(items: RecentSearchEntry[]): string {
  const ranked = rankPersonalSearches(items, 12);
  let sliceCount = ranked.length;
  while (sliceCount >= 0) {
    const compact = ranked.slice(0, sliceCount).map((it) => ({
      q: it.query.slice(0, 120),
      c: (it.category || 'Web調査').slice(0, 40),
      h: (it.summaryHint || '').slice(0, 80),
      m: it.mode || 'research',
      n: Math.max(1, Math.trunc(it.hitCount || 1)),
      t: new Date(it.searchedAt || Date.now()).getTime() || Date.now(),
      p: it.pinned ? 1 : undefined,
    }));
    const encoded = encodeURIComponent(JSON.stringify(compact));
    if (encoded.length <= 3200 || sliceCount === 0) {
      return encoded;
    }
    sliceCount -= 1;
  }
  return encodeURIComponent('[]');
}
