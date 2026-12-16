import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AppMode,
  AttachedFileItem,
  CanvasItem,
  ClarificationAnswer,
  ClarificationQuestion,
  GlobalPoolSummary,
  PictureItem,
  PicturesSearchResult,
  RecentSearchEntry,
  ReportSection,
  ResearchAppendResponse,
  ResearchReport,
  ResearchStage,
  SavedCloudNote,
  SearchResultCard,
  SitesSearchResult,
  SupportedLanguageCode,
  ViewType,
  WordsSearchResult,
  WorkspaceExportTarget,
} from './types/search';
import { MOCK_RECENT_SEARCHES } from './data/mockData';
import {
  clearPersonalCookieSearches,
  fetchPictureTab,
  fetchRecentSearches,
  generateClarificationQuestions,
  lookupWords,
  recordPersonalCookieSearch,
  runGuidedResearchStream,
  searchPictures,
  searchSites,
  translateResearchReport,
  triggerServerRecentRollup,
} from './utils/geminiClient';
import { isHourlyCacheExpired, sortCitationsByAuthority } from './utils/researchHelpers';
import {
  mergeAndRankPersonalSearches,
  rankPersonalSearches,
  sanitizeRecentEntryId,
} from './utils/recentRanking';
import {
  authorizeWorkspaceScopes,
  signInWithGoogle,
  signOutGoogle,
  subscribeAuthState,
} from './firebase';
import {
  clearUserCanvasInFirestore,
  deleteCanvasItemFromFirestore,
  deleteCloudNoteFromFirestore,
  deleteUserRecentSearchFromFirestore,
  fetchGlobalRankingAndPoolFromFirestore,
  loadUserCanvasItemsFromFirestore,
  loadUserCloudNotesFromFirestore,
  loadUserRecentSearchesFromFirestore,
  recordSearchInFirestorePool,
  rollupAndResetFirestorePool,
  saveCloudNoteToFirestore,
  syncCanvasItemToFirestore,
  togglePinUserSearchInFirestore,
  upsertUserProfileToFirestore,
  upsertUserRecentSearchToFirestore,
} from './utils/firestoreService';
import { getUiText } from './utils/i18n';
import { APP_MODE_CONFIG, APP_MODE_ORDER, cycleAppMode } from './utils/modeConfig';
import { Header } from './components/Header';
import { ActionCanvas, DroppedCanvasPayload } from './components/ActionCanvas';
import { HomeHero } from './components/HomeHero';
import { ClarificationStep } from './components/ClarificationStep';
import {
  ResearchProgressStep,
  ResearchProgressView,
} from './components/ResearchProgressView';
import { ResearchWorkspaceView } from './components/ResearchWorkspaceView';
import { PicturesView } from './components/views/PicturesView';
import { WordsView } from './components/views/WordsView';
import { SitesView } from './components/views/SitesView';
import { CardSummaryModal } from './components/CardSummaryModal';
import { VoiceLiveModal } from './components/VoiceLiveModal';
import { DocumentAnalyzerModal } from './components/DocumentAnalyzerModal';
import { DeepResearchModal } from './components/DeepResearchModal';
import {
  GoogleWorkspaceSaveModal,
  WorkspaceSaveSource,
} from './components/GoogleWorkspaceSaveModal';
import { AccountSyncModal } from './components/AccountSyncModal';
import { ThemeMode, resolveIsDark } from './utils/theme';
import { AlertCircle, ArrowLeft, RotateCcw } from 'lucide-react';

function readInitialUrlParams(): { initialMode: AppMode; initialQuery: string } {
  if (typeof window === 'undefined') {
    return { initialMode: 'research', initialQuery: '' };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawMode = (params.get('mode') || '').toLowerCase();
    const rawQ = (params.get('q') || '').trim();
    const validMode: AppMode =
      rawMode === 'pictures' || rawMode === 'words' || rawMode === 'sites' || rawMode === 'research'
        ? (rawMode as AppMode)
        : 'research';
    return { initialMode: validMode, initialQuery: rawQ };
  } catch {
    return { initialMode: 'research', initialQuery: '' };
  }
}

export default function App() {
  const initialParams = useMemo(() => readInitialUrlParams(), []);

  // Active Axovara Menu Mode: [RESEARCH] | [PICTURES] | [WORDS] | [SITES]
  const [appMode, setAppMode] = useState<AppMode>(initialParams.initialMode);
  const [modeDirection, setModeDirection] = useState<1 | -1>(1);

  // Guided 4-Stage Research State
  const [researchStage, setResearchStage] = useState<ResearchStage>('home');
  const [inputValue, setInputValue] = useState(initialParams.initialQuery);
  const [activeQuery, setActiveQuery] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<AttachedFileItem[]>([]);
  const attachedFileName = useMemo(
    () => attachedFiles.map((f) => f.fileName).join(', '),
    [attachedFiles]
  );
  const attachedFileContext = useMemo(
    () =>
      attachedFiles
        .map((f) => `【${f.fileName}】\n${f.fileContext}`)
        .join('\n\n'),
    [attachedFiles]
  );
  const [currentView, setCurrentView] = useState<ViewType>('report');

  // Language & Auto-Translation
  const [targetLanguage, setTargetLanguage] = useState<SupportedLanguageCode>('ja');
  const [isTranslating, setIsTranslating] = useState(false);

  // Step 2: AI Clarification Questions (up to 7)
  const [clarifyQuestions, setClarifyQuestions] = useState<ClarificationQuestion[]>([]);
  const [clarifyAnswers, setClarifyAnswers] = useState<Record<string, string[]>>({});
  const [clarifyNote, setClarifyNote] = useState('');
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [clarifyError, setClarifyError] = useState<string | null>(null);

  // Step 3: Live Chain Research Progress
  const [progressSteps, setProgressSteps] = useState<ResearchProgressStep[]>([]);
  const [decisionMeta, setDecisionMeta] = useState<{
    needsMaps: boolean;
    topicDomain: string;
    expertiseLevel: string;
  } | null>(null);
  const [researchError, setResearchError] = useState<string | null>(null);

  // Step 4: Structured Report (調査結果 / 引用元 / 芋づる式探索)
  const [currentReport, setCurrentReport] = useState<ResearchReport | null>(null);

  // [PICTURES] State
  const [picturesActive, setPicturesActive] = useState(false);
  const [picturesResult, setPicturesResult] = useState<PicturesSearchResult | null>(null);
  const [picturesLoading, setPicturesLoading] = useState(false);
  const [picturesError, setPicturesError] = useState<string | null>(null);

  // [WORDS] State
  const [wordsActive, setWordsActive] = useState(false);
  const [wordsResult, setWordsResult] = useState<WordsSearchResult | null>(null);
  const [wordsLoading, setWordsLoading] = useState(false);
  const [wordsError, setWordsError] = useState<string | null>(null);

  // [SITES] State
  const [sitesActive, setSitesActive] = useState(false);
  const [sitesResult, setSitesResult] = useState<SitesSearchResult | null>(null);
  const [sitesLoading, setSitesLoading] = useState(false);
  const [sitesError, setSitesError] = useState<string | null>(null);

  // Hourly Recent Searches (Global Pool + Cookie/Cloud Personal Tabs)
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>(MOCK_RECENT_SEARCHES);
  const [personalSearches, setPersonalSearches] = useState<RecentSearchEntry[]>([]);
  const [recentTab, setRecentTab] = useState<'global' | 'personal'>('global');
  const [poolStats, setPoolStats] = useState<GlobalPoolSummary | null>(null);
  const [recentUpdatedAt, setRecentUpdatedAt] = useState<string>('');
  const [isRefreshingRecent, setIsRefreshingRecent] = useState(false);
  const lastRecentFetchedAtRef = useRef<number>(0);
  const clarifyAbortRef = useRef<AbortController | null>(null);
  const researchAbortRef = useRef<AbortController | null>(null);
  const didAutoRunUrlQueryRef = useRef(false);

  // Google Sign-In, Cross-Device Cloud Sync & Workspace Exports
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [oauthAccessToken, setOauthAccessToken] = useState<string | null>(null);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [cloudNotes, setCloudNotes] = useState<SavedCloudNote[]>([]);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [workspaceSaveState, setWorkspaceSaveState] = useState<{
    isOpen: boolean;
    source: WorkspaceSaveSource | null;
    initialTab: WorkspaceExportTarget;
  }>({
    isOpen: false,
    source: null,
    initialTab: 'gmail',
  });

  // Optional Location Grounding
  const [useLocation, setUseLocation] = useState(false);
  const [latLng, setLatLng] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationLabel, setLocationLabel] = useState<string>('');

  // Utility Modals
  const [summaryCard, setSummaryCard] = useState<SearchResultCard | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [voiceModalMode, setVoiceModalMode] = useState<'voice' | 'translate'>('voice');
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [researchModalOpen, setResearchModalOpen] = useState(false);

  // Theme mode
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved =
        localStorage.getItem('axovara_theme_mode') || localStorage.getItem('aether_theme_mode');
      if (saved === 'auto' || saved === 'light' || saved === 'dark') {
        return saved as ThemeMode;
      }
    } catch {}
    return 'auto';
  });

  const [effectiveIsDark, setEffectiveIsDark] = useState<boolean>(() => resolveIsDark(themeMode));

  useEffect(() => {
    const updateTheme = () => setEffectiveIsDark(resolveIsDark(themeMode));
    updateTheme();
    if (themeMode === 'auto') {
      const interval = setInterval(updateTheme, 60000);
      return () => clearInterval(interval);
    }
  }, [themeMode]);

  useEffect(() => {
    const root = document.documentElement;
    if (effectiveIsDark) {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
  }, [effectiveIsDark]);

  const handleCycleThemeMode = () => {
    setThemeMode((prev) => {
      const next: ThemeMode = prev === 'auto' ? 'light' : prev === 'light' ? 'dark' : 'auto';
      try {
        localStorage.setItem('axovara_theme_mode', next);
      } catch {}
      return next;
    });
  };

  // Action Canvas Persistence (Cards + Saved Research Reports + Saved Images)
  const [canvasItems, setCanvasItems] = useState<CanvasItem[]>(() => {
    try {
      const saved =
        localStorage.getItem('axovara_canvas_items') || localStorage.getItem('aether_canvas_items');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string')
            .map((item) => ({
              id: String(item.id),
              title: String(item.title),
              source: String(item.source || '知見'),
              snippet: String(item.snippet || ''),
              keyPoints: Array.isArray(item.keyPoints) ? item.keyPoints.map(String) : [],
              lens: Array.isArray(item.lens) ? item.lens : ['all'],
              tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
              url: item.url ? String(item.url) : undefined,
              imageUrl: item.imageUrl ? String(item.imageUrl) : undefined,
              thumbnailUrl: item.thumbnailUrl ? String(item.thumbnailUrl) : undefined,
              addedAt: Number(item.addedAt) || Date.now(),
              itemType: item.itemType,
              savedReport: item.savedReport,
            }));
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('axovara_canvas_items', JSON.stringify(canvasItems));
    } catch {}
  }, [canvasItems]);

  // Subscribe to Firebase Authentication state
  useEffect(() => {
    return subscribeAuthState((u, token) => {
      setCurrentUser(u);
      setOauthAccessToken(token);
      if (!u) {
        setCloudNotes([]);
      }
    });
  }, []);

  // Load and merge cross-device Firestore data when user signs in
  useEffect(() => {
    if (!currentUser?.uid || !currentUser.emailVerified) return;
    let cancelled = false;

    const syncCloudOnSignIn = async () => {
      try {
        await upsertUserProfileToFirestore(currentUser, targetLanguage);
        const [cloudSearches, cloudCanvas, cloudSavedNotes, firestoreGlobal] = await Promise.all([
          loadUserRecentSearchesFromFirestore(currentUser.uid).catch(() => []),
          loadUserCanvasItemsFromFirestore(currentUser.uid).catch(() => []),
          loadUserCloudNotesFromFirestore(currentUser.uid).catch(() => []),
          fetchGlobalRankingAndPoolFromFirestore().catch(() => null),
        ]);
        if (cancelled) return;

        // Merge cookie searches + cloud searches and backfill cookie-only searches into Firestore
        setPersonalSearches((prevCookie) => {
          const merged = mergeAndRankPersonalSearches(prevCookie, cloudSearches, 15);
          const cloudNorms = new Set(cloudSearches.map((s) => s.query.trim().toLowerCase()));
          prevCookie
            .filter((s) => !cloudNorms.has(s.query.trim().toLowerCase()))
            .slice(0, 6)
            .forEach((localOnly) => {
              void upsertUserRecentSearchToFirestore(currentUser.uid, {
                query: localOnly.query,
                category: localOnly.category,
                summaryHint: localOnly.summaryHint,
                mode: localOnly.mode || 'research',
                pinned: localOnly.pinned,
              }).catch(() => {});
            });
          return merged;
        });

        // Merge local canvas items + cross-device cloud canvas items
        setCanvasItems((prevLocal) => {
          const localIds = new Set(prevLocal.map((i) => i.id));
          const localMappedIds = new Set(
            prevLocal.map((i) => (i.id.startsWith('cv_') ? i.id : sanitizeRecentEntryId(i.id, 'cv')))
          );
          const merged = [...prevLocal];
          for (const cItem of cloudCanvas) {
            if (!localIds.has(cItem.id) && !localMappedIds.has(cItem.id)) {
              merged.push(cItem);
            }
          }
          const cloudIds = new Set(cloudCanvas.map((i) => i.id));
          prevLocal
            .filter((i) => {
              const docId = i.id.startsWith('cv_') ? i.id : sanitizeRecentEntryId(i.id, 'cv');
              return !cloudIds.has(i.id) && !cloudIds.has(docId);
            })
            .slice(0, 10)
            .forEach((localItem) => {
              void syncCanvasItemToFirestore(currentUser.uid, localItem).catch(() => {});
            });
          return merged.sort((a, b) => b.addedAt - a.addedAt);
        });

        setCloudNotes(cloudSavedNotes);

        if (firestoreGlobal) {
          if (firestoreGlobal.items.length > 0) {
            setRecentSearches(firestoreGlobal.items);
          }
          if (firestoreGlobal.poolStats) {
            setPoolStats(firestoreGlobal.poolStats);
          }
          if (firestoreGlobal.updatedAt) {
            setRecentUpdatedAt(firestoreGlobal.updatedAt);
          }
        }
      } catch (err) {
        console.warn('Cloud sync warning:', err);
      }
    };

    void syncCloudOnSignIn();
    return () => {
      cancelled = true;
    };
  }, [currentUser, targetLanguage]);

  // Lightweight Hourly Refresh for Recent Searches (Server Cookie + Firestore Global Pool)
  const refreshRecentSearches = useCallback(async () => {
    setIsRefreshingRecent(true);
    try {
      const res = await fetchRecentSearches();
      let resolvedGlobalItems = Array.isArray(res.items) ? res.items : [];
      let resolvedPoolStats = res.poolStats || null;
      let resolvedUpdatedAt = res.updatedAt || new Date().toISOString();

      if (Array.isArray(res.personalItems)) {
        setPersonalSearches((prev) =>
          mergeAndRankPersonalSearches(res.personalItems || [], prev, 15)
        );
      }

      if (currentUser?.emailVerified) {
        const fsGlobal = await fetchGlobalRankingAndPoolFromFirestore().catch(() => null);
        if (fsGlobal) {
          if (fsGlobal.items.length > 0) {
            resolvedGlobalItems = fsGlobal.items;
          }
          if (fsGlobal.poolStats) {
            resolvedPoolStats = fsGlobal.poolStats;
            // Auto-rollup & reset Firestore buffer if 1 hour elapsed and signed in
            if (
              fsGlobal.poolStats.totalSearches > 0 &&
              Date.now() - new Date(fsGlobal.poolStats.windowStartedAt).getTime() >= 60 * 60 * 1000
            ) {
              const rolled = await rollupAndResetFirestorePool(
                currentUser,
                resolvedGlobalItems
              ).catch(() => null);
              if (rolled) {
                resolvedGlobalItems = rolled.items;
                resolvedPoolStats = rolled.poolStats;
                resolvedUpdatedAt = rolled.updatedAt;
              }
            }
          }
          if (fsGlobal.updatedAt) {
            resolvedUpdatedAt = fsGlobal.updatedAt;
          }
        }
      }

      if (resolvedGlobalItems.length > 0) {
        setRecentSearches(resolvedGlobalItems);
      }
      if (resolvedPoolStats) {
        setPoolStats(resolvedPoolStats);
      }
      setRecentUpdatedAt(resolvedUpdatedAt);
      lastRecentFetchedAtRef.current = Date.now();
    } catch {
      // Retain existing list gracefully if offline
    } finally {
      setIsRefreshingRecent(false);
    }
  }, [currentUser]);

  useEffect(() => {
    void refreshRecentSearches();
    const timer = setInterval(() => {
      if (isHourlyCacheExpired(lastRecentFetchedAtRef.current)) {
        void refreshRecentSearches();
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [refreshRecentSearches]);

  // Record a search into Cookie + Server Pool + (when signed in) Firestore Pool & Personal Sync
  const trackSearchActivity = useCallback(
    async (
      rawQuery: string,
      mode: AppMode,
      summaryHint: string,
      category: string
    ) => {
      const q = rawQuery.trim();
      if (!q) return;

      try {
        const cookieRes = await recordPersonalCookieSearch({
          query: q,
          category,
          summaryHint,
          mode,
        });
        if (Array.isArray(cookieRes.personalItems)) {
          setPersonalSearches((prev) =>
            mergeAndRankPersonalSearches(cookieRes.personalItems, prev, 15)
          );
        }
        if (cookieRes.poolStats && !currentUser?.emailVerified) {
          setPoolStats(cookieRes.poolStats);
        }
      } catch {
        // Fallback local update
      }

      if (currentUser?.uid && currentUser.emailVerified) {
        try {
          await Promise.all([
            recordSearchInFirestorePool(
              currentUser,
              { query: q, category, summaryHint, mode },
              recentSearches
            ),
            upsertUserRecentSearchToFirestore(currentUser.uid, {
              query: q,
              category,
              summaryHint,
              mode,
            }),
          ]);
          const [updatedCloudPersonal, fsGlobal] = await Promise.all([
            loadUserRecentSearchesFromFirestore(currentUser.uid).catch(() => []),
            fetchGlobalRankingAndPoolFromFirestore().catch(() => null),
          ]);
          if (updatedCloudPersonal.length > 0) {
            setPersonalSearches((prev) =>
              mergeAndRankPersonalSearches(prev, updatedCloudPersonal, 15)
            );
          }
          if (fsGlobal?.poolStats) {
            setPoolStats(fsGlobal.poolStats);
          }
          if (fsGlobal?.items && fsGlobal.items.length > 0) {
            setRecentSearches(fsGlobal.items);
          }
        } catch (err) {
          console.warn('Firestore search sync warning:', err);
        }
      }
    },
    [currentUser, recentSearches]
  );

  const handleRollupGlobalNow = async () => {
    setIsRefreshingRecent(true);
    try {
      const srv = await triggerServerRecentRollup();
      let items = srv.items;
      let stats = srv.poolStats;
      let updatedAt = srv.updatedAt;

      if (currentUser?.emailVerified) {
        const fsRolled = await rollupAndResetFirestorePool(currentUser, srv.items);
        items = fsRolled.items;
        stats = fsRolled.poolStats;
        updatedAt = fsRolled.updatedAt;
      }

      if (items.length > 0) setRecentSearches(items);
      setPoolStats(stats);
      setRecentUpdatedAt(updatedAt);
    } catch (err) {
      console.warn('Global rollup warning:', err);
    } finally {
      setIsRefreshingRecent(false);
    }
  };

  const handleTogglePinSearch = async (entry: RecentSearchEntry) => {
    const nextPinned = !entry.pinned;
    setPersonalSearches((prev) =>
      rankPersonalSearches(
        prev.map((it) =>
          it.query.toLowerCase() === entry.query.toLowerCase()
            ? { ...it, pinned: nextPinned }
            : it
        ),
        15
      )
    );
    if (currentUser?.uid && currentUser.emailVerified) {
      const entryId = entry.id.startsWith('me_')
        ? entry.id
        : sanitizeRecentEntryId(entry.query, 'me');
      await upsertUserRecentSearchToFirestore(currentUser.uid, {
        query: entry.query,
        category: entry.category,
        summaryHint: entry.summaryHint,
        mode: entry.mode || 'research',
        pinned: nextPinned,
      }).catch(() => togglePinUserSearchInFirestore(currentUser.uid, entryId, nextPinned));
    }
  };

  const handleDeletePersonalSearch = async (entry: RecentSearchEntry) => {
    try {
      const res = await clearPersonalCookieSearches(entry.query);
      setPersonalSearches((prev) =>
        rankPersonalSearches(
          prev.filter((it) => it.query.toLowerCase() !== entry.query.toLowerCase()),
          15
        )
      );
      if (Array.isArray(res.personalItems) && !currentUser) {
        setPersonalSearches(res.personalItems);
      }
    } catch {}
    if (currentUser?.uid && currentUser.emailVerified) {
      const entryId = entry.id.startsWith('me_')
        ? entry.id
        : sanitizeRecentEntryId(entry.query, 'me');
      await deleteUserRecentSearchFromFirestore(currentUser.uid, entryId).catch(() => {});
    }
  };

  const handleClearPersonalSearches = async () => {
    const currentEntries = [...personalSearches];
    setPersonalSearches([]);
    await clearPersonalCookieSearches().catch(() => {});
    if (currentUser?.uid && currentUser.emailVerified) {
      await Promise.all(
        currentEntries.map((entry) => {
          const entryId = entry.id.startsWith('me_')
            ? entry.id
            : sanitizeRecentEntryId(entry.query, 'me');
          return deleteUserRecentSearchFromFirestore(currentUser.uid, entryId).catch(() => {});
        })
      );
    }
  };

  const handleGoogleSignIn = async () => {
    setIsAuthBusy(true);
    try {
      const res = await signInWithGoogle();
      setCurrentUser(res.user);
      setOauthAccessToken(res.accessToken);
    } catch (err) {
      console.warn('Google sign-in skipped/cancelled:', err);
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleReauthorizeWorkspaceScopes = async (): Promise<string | null> => {
    const token = await authorizeWorkspaceScopes();
    setOauthAccessToken(token);
    return token;
  };

  const handleSaveCloudNote = async (note: {
    title: string;
    content: string;
    query: string;
    exportTarget: WorkspaceExportTarget;
    externalUrl?: string;
  }): Promise<SavedCloudNote | null> => {
    if (!currentUser?.uid || !currentUser.emailVerified) return null;
    const saved = await saveCloudNoteToFirestore(currentUser.uid, note);
    setCloudNotes((prev) => [saved, ...prev.filter((n) => n.id !== saved.id)]);
    return saved;
  };

  const handleDeleteCloudNote = async (noteId: string) => {
    setCloudNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (currentUser?.uid && currentUser.emailVerified) {
      await deleteCloudNoteFromFirestore(currentUser.uid, noteId).catch(() => {});
    }
  };

  // Optional Location Toggle
  const handleToggleLocation = () => {
    const uiTxt = getUiText(targetLanguage);
    if (useLocation) {
      setUseLocation(false);
      setLatLng(null);
      setLocationLabel('');
      return;
    }
    if (!navigator.geolocation) {
      setUseLocation(true);
      setLocationLabel(uiTxt.locationActive);
      return;
    }
    setUseLocation(true);
    setLocationLabel('GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatLng({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        setLocationLabel(uiTxt.locationActive);
      },
      () => {
        setLocationLabel(uiTxt.locationActive);
      },
      { timeout: 6000 }
    );
  };

  // Menu Mode Switchers (< / > and direct mode tabs)
  const resetSubModesToHome = () => {
    clarifyAbortRef.current?.abort();
    researchAbortRef.current?.abort();
    setIsLoadingQuestions(false);
    setResearchStage('home');
    setResearchError(null);
    setClarifyError(null);
    setPicturesActive(false);
    setWordsActive(false);
    setSitesActive(false);
  };

  const handleStepMode = (step: 1 | -1) => {
    setModeDirection(step);
    setAppMode((prev) => cycleAppMode(prev, step));
    resetSubModesToHome();
  };

  const handleSelectMode = (nextMode: AppMode) => {
    if (nextMode === appMode) {
      resetSubModesToHome();
      return;
    }
    const currIdx = APP_MODE_ORDER.indexOf(appMode);
    const nextIdx = APP_MODE_ORDER.indexOf(nextMode);
    setModeDirection(nextIdx >= currIdx ? 1 : -1);
    setAppMode(nextMode);
    resetSubModesToHome();
  };

  // [RESEARCH] Step 1 -> Step 2: Enter Clarification Stage
  const handleStartGuidedFlow = useCallback(
    async (rawQuery: string) => {
      const q = rawQuery.trim();
      if (!q) return;

      clarifyAbortRef.current?.abort();
      researchAbortRef.current?.abort();
      const controller = new AbortController();
      clarifyAbortRef.current = controller;

      setAppMode('research');
      setInputValue(q);
      setActiveQuery(q);
      setResearchStage('clarifying');
      setIsLoadingQuestions(true);
      setClarifyError(null);
      setClarifyQuestions([]);
      setClarifyAnswers({});
      setClarifyNote('');
      void trackSearchActivity(q, 'research', '多角的なWeb・引用リサーチ', 'Web調査');

      try {
        const res = await generateClarificationQuestions(
          {
            query: q,
            fileSummary: attachedFileContext || undefined,
            targetLanguage,
          },
          controller.signal
        );
        if (controller.signal.aborted) return;
        setClarifyQuestions((res.questions || []).slice(0, 7));
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setClarifyError(err?.message || '質問の設計に失敗しました。');
      } finally {
        if (clarifyAbortRef.current === controller) {
          clarifyAbortRef.current = null;
          setIsLoadingQuestions(false);
        }
      }
    },
    [attachedFileContext, targetLanguage, trackSearchActivity]
  );

  // [PICTURES] Run search & add custom "+1 keyword" tab
  const runPicturesSearch = useCallback(
    async (rawQuery: string, langOverride?: SupportedLanguageCode) => {
      const q = rawQuery.trim();
      if (!q) return;
      setAppMode('pictures');
      setInputValue(q);
      setActiveQuery(q);
      setPicturesActive(true);
      setPicturesLoading(true);
      setPicturesError(null);
      void trackSearchActivity(q, 'pictures', 'PICTURES で画像検索・分類', 'PICTURES');
      try {
        const res = await searchPictures(q, langOverride || targetLanguage);
        setPicturesResult(res);
      } catch (err: any) {
        setPicturesError(err?.message || 'Image search failed.');
      } finally {
        setPicturesLoading(false);
      }
    },
    [targetLanguage, trackSearchActivity]
  );

  const handleAddCustomPictureTab = async (addedKeyword: string) => {
    if (!picturesResult?.query || !addedKeyword.trim()) return;
    const tab = await fetchPictureTab(
      picturesResult.query,
      addedKeyword.trim(),
      targetLanguage
    );
    setPicturesResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tabs: [...prev.tabs, tab],
      };
    });
  };

  const handleLoadMorePictures = async (tabId: string) => {
    if (!picturesResult?.query) return;
    const targetTab = picturesResult.tabs.find((t) => t.id === tabId);
    if (!targetTab) return;
    const nextPage = (targetTab.page || 1) + 1;
    const excludeUrls = targetTab.images.map((im) => im.imageUrl);
    const fetched = await fetchPictureTab(
      picturesResult.query,
      targetTab.addedKeyword,
      targetLanguage,
      { page: nextPage, excludeUrls }
    );
    setPicturesResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tabs: prev.tabs.map((t) => {
          if (t.id !== tabId) return t;
          const existing = new Set(t.images.map((im) => im.imageUrl.toLowerCase()));
          const additions = (fetched.images || []).filter(
            (im) => !existing.has(im.imageUrl.toLowerCase())
          );
          return {
            ...t,
            images: [...t.images, ...additions],
            page: nextPage,
            hasMore: additions.length > 0 && Boolean(fetched.hasMore),
          };
        }),
      };
    });
  };

  // [WORDS] Run lookup
  const runWordsLookup = useCallback(
    async (rawQuery: string, langOverride?: SupportedLanguageCode) => {
      const q = rawQuery.trim();
      if (!q) return;
      setAppMode('words');
      setInputValue(q);
      setActiveQuery(q);
      setWordsActive(true);
      setWordsLoading(true);
      setWordsError(null);
      void trackSearchActivity(q, 'words', 'WORDS で意味・用法を調査', 'WORDS');
      try {
        const res = await lookupWords(q, langOverride || targetLanguage);
        setWordsResult(res);
      } catch (err: any) {
        setWordsError(err?.message || 'Word lookup failed.');
      } finally {
        setWordsLoading(false);
      }
    },
    [targetLanguage, trackSearchActivity]
  );

  // [SITES] Run Google-style site search
  const runSitesSearch = useCallback(
    async (rawQuery: string, langOverride?: SupportedLanguageCode) => {
      const q = rawQuery.trim();
      if (!q) return;
      setAppMode('sites');
      setInputValue(q);
      setActiveQuery(q);
      setSitesActive(true);
      setSitesLoading(true);
      setSitesError(null);
      void trackSearchActivity(q, 'sites', 'SITES で関連ウェブサイトを検索', 'SITES');
      try {
        const res = await searchSites(q, langOverride || targetLanguage);
        setSitesResult(res);
      } catch (err: any) {
        setSitesError(err?.message || 'Site search failed.');
      } finally {
        setSitesLoading(false);
      }
    },
    [targetLanguage, trackSearchActivity]
  );

  const handleLoadMoreSites = async () => {
    if (!sitesResult?.query) return;
    const nextPage = (sitesResult.page || 1) + 1;
    const excludeUrls = sitesResult.items.map((it) => it.url);
    const more = await searchSites(sitesResult.query, targetLanguage, undefined, {
      page: nextPage,
      excludeUrls,
    });
    setSitesResult((prev) => {
      if (!prev) return prev;
      const existing = new Set(prev.items.map((it) => it.url.toLowerCase().replace(/\/$/, '')));
      const additions = (more.items || []).filter(
        (it) => !existing.has(it.url.toLowerCase().replace(/\/$/, ''))
      );
      return {
        ...prev,
        items: [...prev.items, ...additions],
        page: nextPage,
        hasMore: additions.length > 0 && Boolean(more.hasMore),
        totalNote: String(prev.items.length + additions.length),
      };
    });
  };

  // Auto-run when opened via new tab (?mode=pictures&q=..., ?mode=words&q=..., etc.)
  useEffect(() => {
    if (didAutoRunUrlQueryRef.current) return;
    didAutoRunUrlQueryRef.current = true;
    const { initialMode, initialQuery } = initialParams;
    if (!initialQuery) return;
    if (initialMode === 'pictures') {
      runPicturesSearch(initialQuery);
    } else if (initialMode === 'words') {
      runWordsLookup(initialQuery);
    } else if (initialMode === 'sites') {
      runSitesSearch(initialQuery);
    } else {
      handleStartGuidedFlow(initialQuery);
    }
  }, [initialParams, runPicturesSearch, runWordsLookup, runSitesSearch, handleStartGuidedFlow]);

  // Unified dispatch from HomeHero & Voice search
  const handleSubmitForActiveMode = (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    if (appMode === 'pictures') {
      runPicturesSearch(q);
    } else if (appMode === 'words') {
      runWordsLookup(q);
    } else if (appMode === 'sites') {
      runSitesSearch(q);
    } else {
      handleStartGuidedFlow(q);
    }
  };

  const handleSelectClarifyOption = (
    questionId: string,
    label: string,
    multiSelect?: boolean
  ) => {
    setClarifyAnswers((prev) => {
      const current = prev[questionId] || [];
      if (multiSelect) {
        const next = current.includes(label)
          ? current.filter((l) => l !== label)
          : [...current, label];
        return { ...prev, [questionId]: next };
      }
      return { ...prev, [questionId]: [label] };
    });
  };

  // Step 2 -> Step 3 -> Step 4: Execute Guided Chain Investigation Stream
  const handleBeginInvestigation = async (skipQuestions: boolean = false) => {
    if (!activeQuery.trim()) return;

    researchAbortRef.current?.abort();
    const controller = new AbortController();
    researchAbortRef.current = controller;

    const compiledAnswers: ClarificationAnswer[] = skipQuestions
      ? []
      : clarifyQuestions
          .filter((q) => (clarifyAnswers[q.id] || []).length > 0)
          .map((q) => ({
            questionId: q.id,
            question: q.question,
            selectedLabels: clarifyAnswers[q.id],
          }));

    if (!skipQuestions && clarifyNote.trim()) {
      compiledAnswers.push({
        questionId: 'custom_note',
        question: '追加要望・条件',
        selectedLabels: [clarifyNote.trim()],
      });
    }

    setResearchStage('investigating');
    setProgressSteps([]);
    setDecisionMeta(null);
    setResearchError(null);

    try {
      await runGuidedResearchStream(
        {
          query: activeQuery,
          answers: compiledAnswers,
          fileContext: attachedFileContext || undefined,
          fileName: attachedFileName || undefined,
          targetLanguage,
          latLng: useLocation ? latLng : null,
        },
        (ev) => {
          if (controller.signal.aborted) return;
          if (ev.type === 'step') {
            setProgressSteps((prev) => {
              const idx = prev.findIndex((s) => s.id === ev.id);
              const nextStep: ResearchProgressStep = {
                id: ev.id,
                status: ev.status,
                label: ev.label,
                detail: ev.detail,
              };
              if (idx >= 0) {
                const clone = [...prev];
                clone[idx] = nextStep;
                return clone;
              }
              return [...prev, nextStep];
            });
          } else if (ev.type === 'decision') {
            setDecisionMeta({
              needsMaps: ev.needsMaps,
              topicDomain: ev.topicDomain,
              expertiseLevel: ev.expertiseLevel,
            });
          } else if (ev.type === 'report') {
            setCurrentReport(ev.report);
            setCurrentView('report');
            setResearchStage('results');
            refreshRecentSearches();
          } else if (ev.type === 'error') {
            setResearchError(ev.message);
          }
        },
        controller.signal
      );
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setResearchError(err?.message || '調査の実行中にエラーが発生しました。');
    } finally {
      if (researchAbortRef.current === controller) {
        researchAbortRef.current = null;
      }
    }
  };

  // Language switch with automatic AI translation of active ResearchReport or active mode refresh
  const handleLanguageChange = async (nextLang: SupportedLanguageCode) => {
    setTargetLanguage(nextLang);
    if (appMode === 'research' && researchStage === 'results' && currentReport && !isTranslating) {
      setIsTranslating(true);
      try {
        const translated = await translateResearchReport(nextLang, currentReport);
        setCurrentReport(translated);
      } catch (err) {
        console.warn('Auto report translation error:', err);
      } finally {
        setIsTranslating(false);
      }
    } else if (appMode === 'words' && wordsActive && activeQuery) {
      runWordsLookup(activeQuery, nextLang);
    } else if (appMode === 'sites' && sitesActive && activeQuery) {
      runSitesSearch(activeQuery, nextLang);
    } else if (appMode === 'pictures' && picturesActive && activeQuery) {
      runPicturesSearch(activeQuery, nextLang);
    }
  };

  const handleResetToHome = () => {
    resetSubModesToHome();
  };

  // Action Canvas Handlers (Synced to Firestore across devices when signed in)
  const handleSaveReportToCanvas = (report: ResearchReport) => {
    if (canvasItems.some((item) => item.id === report.id)) return;
    const newItem: CanvasItem = {
      id: report.id,
      title: report.title,
      source: `調査レポート (${report.citations.length}件の引用元)`,
      snippet: report.executiveSummary,
      keyPoints: report.sections.slice(0, 3).map((s) => s.heading),
      lens: ['all'],
      tags: [report.query],
      url: '#',
      addedAt: Date.now(),
      itemType: 'report',
      savedReport: report,
    };
    setCanvasItems((prev) => [newItem, ...prev]);
    if (currentUser?.uid && currentUser.emailVerified) {
      void syncCanvasItemToFirestore(currentUser.uid, newItem).catch(() => {});
    }
  };

  const handleSavePictureToCanvas = (pic: PictureItem, queryContext: string) => {
    const thumb = pic.thumbnailUrl || pic.imageUrl;
    if (canvasItems.some((item) => item.id === pic.id || (item.imageUrl && item.imageUrl === thumb))) {
      return;
    }
    const newItem: CanvasItem = {
      id: pic.id,
      title: pic.title,
      source: pic.sourceTitle || pic.domain,
      snippet: `${queryContext} の画像（出典: ${pic.domain}）`,
      keyPoints: [pic.license ? `ライセンス: ${pic.license}` : `掲載元: ${pic.domain}`],
      lens: ['all'],
      tags: ['PICTURES', queryContext],
      url: pic.sourceUrl,
      imageUrl: pic.imageUrl || thumb,
      thumbnailUrl: thumb,
      addedAt: Date.now(),
      itemType: 'image',
    };
    setCanvasItems((prev) => [newItem, ...prev]);
    if (currentUser?.uid && currentUser.emailVerified) {
      void syncCanvasItemToFirestore(currentUser.uid, newItem).catch(() => {});
    }
  };

  const handleAddToCanvas = (card: DroppedCanvasPayload) => {
    if (canvasItems.some((item) => item.id === card.id)) return;
    const newItem: CanvasItem = {
      id: card.id,
      title: card.originalTitle || card.title,
      source: card.source,
      snippet: card.snippet,
      keyPoints: card.keyPoints,
      lens: card.lens,
      tags: card.tags,
      url: card.url,
      imageUrl: card.imageUrl,
      thumbnailUrl: card.thumbnailUrl,
      addedAt: Date.now(),
      itemType: card.itemType || 'card',
    };
    setCanvasItems((prev) => [newItem, ...prev]);
    if (currentUser?.uid && currentUser.emailVerified) {
      void syncCanvasItemToFirestore(currentUser.uid, newItem).catch(() => {});
    }
  };

  const handleOpenSavedReport = (report: ResearchReport) => {
    setAppMode('research');
    setCurrentReport(report);
    setActiveQuery(report.query);
    setInputValue(report.query);
    setCurrentView('report');
    setResearchStage('results');
  };

  const handleRemoveFromCanvas = (id: string) => {
    setCanvasItems((prev) => prev.filter((item) => item.id !== id));
    if (currentUser?.uid && currentUser.emailVerified) {
      void deleteCanvasItemFromFirestore(currentUser.uid, id).catch(() => {});
    }
  };

  const handleClearCanvas = () => {
    setCanvasItems([]);
    if (currentUser?.uid && currentUser.emailVerified) {
      void clearUserCanvasInFirestore(currentUser.uid).catch(() => {});
    }
  };

  const handleOpenVoiceModal = (mode: 'voice' | 'translate') => {
    setVoiceModalMode(mode);
    setVoiceModalOpen(true);
  };

  // Append AI consultation replies, uploaded files, or continuous search results directly to active ResearchReport
  const handleAppendSectionToReport = (section: ReportSection) => {
    setCurrentReport((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        sections: [...prev.sections, section],
      };
    });
  };

  const handleAppendResearchPackage = (pkg: ResearchAppendResponse) => {
    setCurrentReport((prev) => {
      if (!prev) return prev;
      const existingUrls = new Set(prev.citations.map((c) => c.url));
      const newCitations = (pkg.citations || []).filter((c) => c.url && !existingUrls.has(c.url));
      const existingFigUrls = new Set(
        prev.figures.map((f) => f.imageUrl).filter(Boolean) as string[]
      );
      const newFigures = (pkg.figures || []).filter(
        (f) => !f.imageUrl || !existingFigUrls.has(f.imageUrl)
      );
      const existingTerms = new Set(prev.glossary.map((g) => g.term.toLowerCase()));
      const newGlossary = (pkg.glossary || []).filter(
        (g) => g.term && !existingTerms.has(g.term.toLowerCase())
      );
      return {
        ...prev,
        sections: [...prev.sections, pkg.section],
        citations: sortCitationsByAuthority([...prev.citations, ...newCitations]),
        figures: [...prev.figures, ...newFigures],
        glossary: [...prev.glossary, ...newGlossary],
      };
    });
  };

  const ui = getUiText(targetLanguage);
  const modeCfg = APP_MODE_CONFIG[appMode];
  const isShowingSubView =
    (appMode === 'research' && researchStage !== 'home') ||
    (appMode === 'pictures' && picturesActive) ||
    (appMode === 'words' && wordsActive) ||
    (appMode === 'sites' && sitesActive);

  const viewAnimationKey =
    appMode === 'research'
      ? `research-${researchStage}`
      : `${appMode}-${isShowingSubView ? 'active' : 'home'}`;

  return (
    <div
      className={`min-h-screen flex flex-col relative transition-colors duration-300 ${
        effectiveIsDark
          ? `${modeCfg.pageBgDark} text-slate-100`
          : `${modeCfg.pageBgLight} text-slate-900`
      }`}
    >
      {/* Subtle Light/Dark Atmospheric Base Glow per Mode */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 transition-opacity duration-500 ${
          effectiveIsDark ? modeCfg.ambientGlowDark : modeCfg.ambientGlowLight
        }`}
      />
      <div className="relative z-10 min-h-screen flex flex-col">
      <Header
        appMode={appMode}
        modeDirection={modeDirection}
        onStepMode={handleStepMode}
        onSelectMode={handleSelectMode}
        researchStage={researchStage}
        activeQuery={activeQuery}
        targetLanguage={targetLanguage}
        onLanguageChange={handleLanguageChange}
        isTranslating={isTranslating}
        isDark={effectiveIsDark}
        themeMode={themeMode}
        onCycleThemeMode={handleCycleThemeMode}
        onResetToHome={handleResetToHome}
        onOpenVoiceModal={handleOpenVoiceModal}
        onOpenDocsModal={() => setDocsModalOpen(true)}
        onOpenResearchModal={() => setResearchModalOpen(true)}
        user={currentUser}
        isAuthBusy={isAuthBusy}
        onSignIn={handleGoogleSignIn}
        onOpenAccountModal={() => setAccountModalOpen(true)}
      />

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-5 sm:px-6">
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <div className="w-full lg:w-[66%] min-w-0">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={viewAnimationKey}
                initial={{ opacity: 0, x: modeDirection * 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: modeDirection * -14 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                {!isShowingSubView && (
                  <HomeHero
                    appMode={appMode}
                    modeDirection={modeDirection}
                    onStepMode={handleStepMode}
                    onSelectMode={handleSelectMode}
                    query={inputValue}
                    onQueryChange={setInputValue}
                    targetLanguage={targetLanguage}
                    attachedFiles={attachedFiles}
                    onAddAttachedFile={(item) => setAttachedFiles((prev) => [...prev, item])}
                    onRemoveAttachedFile={(id) =>
                      setAttachedFiles((prev) => prev.filter((f) => f.id !== id))
                    }
                    onClearAttachedFiles={() => setAttachedFiles([])}
                    recentSearches={recentSearches}
                    recentUpdatedAt={recentUpdatedAt}
                    isRefreshingRecent={isRefreshingRecent}
                    onRefreshRecent={() => {
                      void refreshRecentSearches();
                    }}
                    recentTab={recentTab}
                    onRecentTabChange={setRecentTab}
                    personalSearches={personalSearches}
                    poolStats={poolStats}
                    isSignedIn={Boolean(currentUser?.emailVerified)}
                    onTogglePinSearch={(entry) => {
                      void handleTogglePinSearch(entry);
                    }}
                    onDeletePersonalSearch={(entry) => {
                      void handleDeletePersonalSearch(entry);
                    }}
                    onClearPersonalSearches={() => {
                      void handleClearPersonalSearches();
                    }}
                    onRollupGlobalNow={() => {
                      void handleRollupGlobalNow();
                    }}
                    useLocation={useLocation}
                    onToggleLocation={handleToggleLocation}
                    locationLabel={locationLabel}
                    onStartFlow={handleSubmitForActiveMode}
                    isBusy={isLoadingQuestions || picturesLoading || wordsLoading || sitesLoading}
                    onOpenVoiceModal={handleOpenVoiceModal}
                    onOpenResearchModal={() => setResearchModalOpen(true)}
                    onOpenDocsModal={() => setDocsModalOpen(true)}
                  />
                )}

                {appMode === 'research' && researchStage === 'clarifying' && (
                  <ClarificationStep
                    query={activeQuery}
                    targetLanguage={targetLanguage}
                    attachedFileName={attachedFileName || undefined}
                    questions={clarifyQuestions}
                    answers={clarifyAnswers}
                    customNote={clarifyNote}
                    isLoadingQuestions={isLoadingQuestions}
                    error={clarifyError}
                    onSelectOption={handleSelectClarifyOption}
                    onCustomNoteChange={setClarifyNote}
                    onStartResearch={handleBeginInvestigation}
                    onRetry={() => handleStartGuidedFlow(activeQuery)}
                    onBackToHome={handleResetToHome}
                  />
                )}

                {appMode === 'research' && researchStage === 'investigating' && (
                  <div className="space-y-4">
                    <ResearchProgressView
                      query={activeQuery}
                      targetLanguage={targetLanguage}
                      steps={progressSteps}
                      decisionMeta={decisionMeta}
                      onCancel={researchError ? undefined : handleResetToHome}
                    />

                    {researchError && (
                      <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 space-y-3">
                        <div className="flex items-start gap-2 text-rose-800 dark:text-rose-200 text-sm font-bold">
                          <AlertCircle className="w-5 h-5 shrink-0" />
                          <span>{researchError}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleBeginInvestigation(false)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white text-xs font-semibold cursor-pointer`}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{ui.clarifyRetry}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleResetToHome}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>{ui.backToInput}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {appMode === 'research' && researchStage === 'results' && currentReport && (
                  <ResearchWorkspaceView
                    report={currentReport}
                    currentView={currentView}
                    onViewChange={setCurrentView}
                    targetLanguage={targetLanguage}
                    canvasItems={canvasItems}
                    onSaveReportToCanvas={handleSaveReportToCanvas}
                    onAddToCanvas={handleAddToCanvas}
                    onSummarizeCard={(c) => setSummaryCard(c)}
                    onAppendSectionToReport={handleAppendSectionToReport}
                    onAppendResearchPackage={handleAppendResearchPackage}
                    onRunFreshResearch={handleStartGuidedFlow}
                    onBackToHome={handleResetToHome}
                    onOpenWorkspaceSave={(target) =>
                      setWorkspaceSaveState({
                        isOpen: true,
                        source: { kind: 'report', report: currentReport },
                        initialTab: target,
                      })
                    }
                  />
                )}

                {appMode === 'pictures' && picturesActive && (
                  <PicturesView
                    query={inputValue}
                    onQueryChange={setInputValue}
                    onSearch={(q) => runPicturesSearch(q)}
                    onAddCustomTab={handleAddCustomPictureTab}
                    onLoadMorePictures={handleLoadMorePictures}
                    result={picturesResult}
                    isLoading={picturesLoading}
                    error={picturesError}
                    canvasItems={canvasItems}
                    onSavePictureToCanvas={handleSavePictureToCanvas}
                    onBackToHome={handleResetToHome}
                    targetLanguage={targetLanguage}
                  />
                )}

                {appMode === 'words' && wordsActive && (
                  <WordsView
                    query={inputValue}
                    onQueryChange={setInputValue}
                    onSearch={(q) => runWordsLookup(q)}
                    result={wordsResult}
                    isLoading={wordsLoading}
                    error={wordsError}
                    canvasItems={canvasItems}
                    onAddToCanvas={handleAddToCanvas}
                    onBackToHome={handleResetToHome}
                    targetLanguage={targetLanguage}
                  />
                )}

                {appMode === 'sites' && sitesActive && (
                  <SitesView
                    query={inputValue}
                    onQueryChange={setInputValue}
                    onSearch={(q) => runSitesSearch(q)}
                    onLoadMoreSites={handleLoadMoreSites}
                    result={sitesResult}
                    isLoading={sitesLoading}
                    error={sitesError}
                    canvasItems={canvasItems}
                    onAddToCanvas={handleAddToCanvas}
                    onBackToHome={handleResetToHome}
                    targetLanguage={targetLanguage}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div
            className={`w-full lg:w-[34%] shrink-0 lg:sticky self-start z-20 ${
              appMode === 'research' && researchStage !== 'home' ? 'top-[128px]' : 'top-[84px]'
            }`}
          >
            <ActionCanvas
              appMode={appMode}
              items={canvasItems}
              targetLanguage={targetLanguage}
              onRemoveItem={handleRemoveFromCanvas}
              onClearCanvas={handleClearCanvas}
              onDropCard={handleAddToCanvas}
              onOpenSavedReport={handleOpenSavedReport}
              isSearchActive={appMode === 'research' && researchStage !== 'home'}
              onOpenWorkspaceSave={(target) =>
                setWorkspaceSaveState({
                  isOpen: true,
                  source: { kind: 'canvas', items: canvasItems },
                  initialTab: target,
                })
              }
            />
          </div>
        </div>
      </main>

      <footer
        className={`border-t ${modeCfg.cardBorder} ${
          effectiveIsDark ? modeCfg.footerBgDark : modeCfg.footerBgLight
        } backdrop-blur-md py-3.5 text-xs text-slate-500 dark:text-slate-400 transition-colors duration-300`}
      >
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            Axovara {modeCfg.bracketText} — {modeCfg.title[targetLanguage] || modeCfg.title.ja}
          </span>
          <span>{ui.footerModesSummary}</span>
        </div>
      </footer>
      </div>

      {/* Modals */}
      <CardSummaryModal
        card={summaryCard}
        targetLanguage={targetLanguage}
        onClose={() => setSummaryCard(null)}
        onAddToCanvas={handleAddToCanvas}
        isItemInCanvas={(id) => canvasItems.some((i) => i.id === id)}
      />

      <VoiceLiveModal
        isOpen={voiceModalOpen}
        initialMode={voiceModalMode}
        targetLanguage={targetLanguage}
        onClose={() => setVoiceModalOpen(false)}
        onTriggerSearch={(q) => {
          setVoiceModalOpen(false);
          handleSubmitForActiveMode(q);
        }}
      />

      <DocumentAnalyzerModal
        isOpen={docsModalOpen}
        targetLanguage={targetLanguage}
        onClose={() => setDocsModalOpen(false)}
        onAddToCanvas={handleAddToCanvas}
        isItemInCanvas={(id) => canvasItems.some((i) => i.id === id)}
      />

      <DeepResearchModal
        isOpen={researchModalOpen}
        initialQuery={activeQuery || inputValue}
        targetLanguage={targetLanguage}
        onClose={() => setResearchModalOpen(false)}
        onAddToCanvas={handleAddToCanvas}
        isItemInCanvas={(id) => canvasItems.some((i) => i.id === id)}
      />

      <GoogleWorkspaceSaveModal
        isOpen={workspaceSaveState.isOpen}
        source={workspaceSaveState.source}
        initialTab={workspaceSaveState.initialTab}
        user={currentUser}
        accessToken={oauthAccessToken}
        targetLanguage={targetLanguage}
        onClose={() => setWorkspaceSaveState((prev) => ({ ...prev, isOpen: false }))}
        onSignIn={handleGoogleSignIn}
        onReauthorizeScopes={handleReauthorizeWorkspaceScopes}
        onSaveCloudNote={handleSaveCloudNote}
      />

      <AccountSyncModal
        isOpen={accountModalOpen}
        user={currentUser}
        targetLanguage={targetLanguage}
        personalSearches={personalSearches}
        cloudNotes={cloudNotes}
        canvasCount={canvasItems.length}
        onClose={() => setAccountModalOpen(false)}
        onSignOut={signOutGoogle}
        onRunSearch={handleSubmitForActiveMode}
        onTogglePinSearch={handleTogglePinSearch}
        onDeleteSearch={handleDeletePersonalSearch}
        onDeleteCloudNote={handleDeleteCloudNote}
      />
    </div>
  );
}
