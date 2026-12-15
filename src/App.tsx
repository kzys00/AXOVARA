import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AppMode,
  AttachedFileItem,
  CanvasItem,
  ClarificationAnswer,
  ClarificationQuestion,
  PictureItem,
  PicturesSearchResult,
  RecentSearchEntry,
  ReportSection,
  ResearchAppendResponse,
  ResearchReport,
  ResearchStage,
  SearchResultCard,
  SitesSearchResult,
  SupportedLanguageCode,
  ViewType,
  WordsSearchResult,
} from './types/search';
import { MOCK_RECENT_SEARCHES } from './data/mockData';
import {
  fetchPictureTab,
  fetchRecentSearches,
  generateClarificationQuestions,
  lookupWords,
  runGuidedResearchStream,
  searchPictures,
  searchSites,
  translateResearchReport,
} from './utils/geminiClient';
import { isHourlyCacheExpired, sortCitationsByAuthority } from './utils/researchHelpers';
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

  // Hourly Recent Searches
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>(MOCK_RECENT_SEARCHES);
  const [recentUpdatedAt, setRecentUpdatedAt] = useState<string>('');
  const [isRefreshingRecent, setIsRefreshingRecent] = useState(false);
  const lastRecentFetchedAtRef = useRef<number>(0);
  const clarifyAbortRef = useRef<AbortController | null>(null);
  const researchAbortRef = useRef<AbortController | null>(null);
  const didAutoRunUrlQueryRef = useRef(false);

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

  // Lightweight Hourly Refresh for Recent Searches
  const refreshRecentSearches = useCallback(async () => {
    setIsRefreshingRecent(true);
    try {
      const res = await fetchRecentSearches();
      if (Array.isArray(res.items) && res.items.length > 0) {
        setRecentSearches(res.items);
      }
      setRecentUpdatedAt(res.updatedAt || new Date().toISOString());
      lastRecentFetchedAtRef.current = Date.now();
    } catch {
      // Retain existing list gracefully if offline
    } finally {
      setIsRefreshingRecent(false);
    }
  }, []);

  useEffect(() => {
    refreshRecentSearches();
    const timer = setInterval(() => {
      if (isHourlyCacheExpired(lastRecentFetchedAtRef.current)) {
        refreshRecentSearches();
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [refreshRecentSearches]);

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
    [attachedFileContext, targetLanguage]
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
      try {
        const res = await searchPictures(q, langOverride || targetLanguage);
        setPicturesResult(res);
      } catch (err: any) {
        setPicturesError(err?.message || 'Image search failed.');
      } finally {
        setPicturesLoading(false);
      }
    },
    [targetLanguage]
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
      try {
        const res = await lookupWords(q, langOverride || targetLanguage);
        setWordsResult(res);
      } catch (err: any) {
        setWordsError(err?.message || 'Word lookup failed.');
      } finally {
        setWordsLoading(false);
      }
    },
    [targetLanguage]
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
      try {
        const res = await searchSites(q, langOverride || targetLanguage);
        setSitesResult(res);
      } catch (err: any) {
        setSitesError(err?.message || 'Site search failed.');
      } finally {
        setSitesLoading(false);
      }
    },
    [targetLanguage]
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

  // Action Canvas Handlers
  const handleSaveReportToCanvas = (report: ResearchReport) => {
    if (canvasItems.some((item) => item.id === report.id)) return;
    setCanvasItems((prev) => [
      {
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
      },
      ...prev,
    ]);
  };

  const handleSavePictureToCanvas = (pic: PictureItem, queryContext: string) => {
    const thumb = pic.thumbnailUrl || pic.imageUrl;
    if (canvasItems.some((item) => item.id === pic.id || (item.imageUrl && item.imageUrl === thumb))) {
      return;
    }
    setCanvasItems((prev) => [
      {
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
      },
      ...prev,
    ]);
  };

  const handleAddToCanvas = (card: DroppedCanvasPayload) => {
    if (canvasItems.some((item) => item.id === card.id)) return;
    setCanvasItems((prev) => [
      {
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
      },
      ...prev,
    ]);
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
  };

  const handleClearCanvas = () => setCanvasItems([]);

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
                    onRefreshRecent={refreshRecentSearches}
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
    </div>
  );
}
