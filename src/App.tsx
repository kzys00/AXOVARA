import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CanvasItem,
  ClarificationAnswer,
  ClarificationQuestion,
  RecentSearchEntry,
  ResearchReport,
  ResearchStage,
  SearchResultCard,
  SupportedLanguageCode,
  ViewType,
} from './types/search';
import { MOCK_RECENT_SEARCHES } from './data/mockData';
import {
  fetchRecentSearches,
  generateClarificationQuestions,
  runGuidedResearchStream,
  translateResearchReport,
} from './utils/geminiClient';
import { isHourlyCacheExpired } from './utils/researchHelpers';
import { Header } from './components/Header';
import { ActionCanvas } from './components/ActionCanvas';
import { HomeHero } from './components/HomeHero';
import { ClarificationStep } from './components/ClarificationStep';
import {
  ResearchProgressStep,
  ResearchProgressView,
} from './components/ResearchProgressView';
import { ResearchWorkspaceView } from './components/ResearchWorkspaceView';
import { CardSummaryModal } from './components/CardSummaryModal';
import { VoiceLiveModal } from './components/VoiceLiveModal';
import { DocumentAnalyzerModal } from './components/DocumentAnalyzerModal';
import { DeepResearchModal } from './components/DeepResearchModal';
import { ChatbotDrawer } from './components/ChatbotDrawer';
import { ThemeMode, resolveIsDark } from './utils/theme';
import { AlertCircle, ArrowLeft, RotateCcw } from 'lucide-react';

export default function App() {
  // Guided 4-Stage Research State
  const [researchStage, setResearchStage] = useState<ResearchStage>('home');
  const [inputValue, setInputValue] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [attachedFileName, setAttachedFileName] = useState('');
  const [attachedFileContext, setAttachedFileContext] = useState('');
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

  // Hourly Recent Searches
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>(MOCK_RECENT_SEARCHES);
  const [recentUpdatedAt, setRecentUpdatedAt] = useState<string>('');
  const [isRefreshingRecent, setIsRefreshingRecent] = useState(false);
  const lastRecentFetchedAtRef = useRef<number>(0);
  const clarifyAbortRef = useRef<AbortController | null>(null);
  const researchAbortRef = useRef<AbortController | null>(null);

  // Optional Location Grounding
  const [useLocation, setUseLocation] = useState(false);
  const [latLng, setLatLng] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationLabel, setLocationLabel] = useState<string>('');

  // Utility Modals & Drawers
  const [summaryCard, setSummaryCard] = useState<SearchResultCard | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [voiceModalMode, setVoiceModalMode] = useState<'voice' | 'translate'>('voice');
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [researchModalOpen, setResearchModalOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);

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
    if (effectiveIsDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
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

  // Action Canvas Persistence (Cards + Saved Research Reports)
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
    if (useLocation) {
      setUseLocation(false);
      setLatLng(null);
      setLocationLabel('');
      return;
    }
    if (!navigator.geolocation) {
      setUseLocation(true);
      setLocationLabel('現在地利用 ON');
      return;
    }
    setUseLocation(true);
    setLocationLabel('測位中...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatLng({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        setLocationLabel('現在地取得済');
      },
      () => {
        setLocationLabel('位置連携 ON (既定地域)');
      },
      { timeout: 6000 }
    );
  };

  // Step 1 -> Step 2: Enter Clarification Stage
  const handleStartGuidedFlow = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;

    clarifyAbortRef.current?.abort();
    researchAbortRef.current?.abort();
    const controller = new AbortController();
    clarifyAbortRef.current = controller;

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

  // Language switch with automatic AI translation of active ResearchReport
  const handleLanguageChange = async (nextLang: SupportedLanguageCode) => {
    setTargetLanguage(nextLang);
    if (researchStage === 'results' && currentReport && !isTranslating) {
      setIsTranslating(true);
      try {
        const translated = await translateResearchReport(nextLang, currentReport);
        setCurrentReport(translated);
      } catch (err) {
        console.warn('Auto report translation error:', err);
      } finally {
        setIsTranslating(false);
      }
    }
  };

  const handleResetToHome = () => {
    clarifyAbortRef.current?.abort();
    researchAbortRef.current?.abort();
    setIsLoadingQuestions(false);
    setResearchStage('home');
    setResearchError(null);
    setClarifyError(null);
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

  const handleAddToCanvas = (card: SearchResultCard) => {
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
        addedAt: Date.now(),
        itemType: 'card',
      },
      ...prev,
    ]);
  };

  const handleOpenSavedReport = (report: ResearchReport) => {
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

  // Context cards for AI Chat Drawer & Card Summary
  const contextCardsForDrawer: SearchResultCard[] = useMemo(() => {
    if (!currentReport) return [];
    return currentReport.citations.map((c) => ({
      id: c.id,
      title: c.title,
      originalTitle: c.title,
      source: c.domain,
      sourceType: c.sourceCategory === 'paper' ? 'paper' : 'official',
      url: c.url,
      lens: ['all', 'expert'],
      credibilityScore: c.authorityScore,
      snippet: c.excerpt,
      keyPoints: [c.excerpt],
      tags: [currentReport.query],
    }));
  }, [currentReport]);

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors duration-200 ${
        effectiveIsDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      <Header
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
        onOpenChatDrawer={() => setChatDrawerOpen(true)}
      />

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-5 sm:px-6">
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <div className="w-full lg:w-[66%] min-w-0">
            {researchStage === 'home' && (
              <HomeHero
                query={inputValue}
                onQueryChange={setInputValue}
                targetLanguage={targetLanguage}
                attachedFileName={attachedFileName}
                attachedFileContext={attachedFileContext}
                onAttachFile={(name, ctx) => {
                  setAttachedFileName(name);
                  setAttachedFileContext(ctx);
                }}
                onClearAttachedFile={() => {
                  setAttachedFileName('');
                  setAttachedFileContext('');
                }}
                recentSearches={recentSearches}
                recentUpdatedAt={recentUpdatedAt}
                isRefreshingRecent={isRefreshingRecent}
                onRefreshRecent={refreshRecentSearches}
                useLocation={useLocation}
                onToggleLocation={handleToggleLocation}
                locationLabel={locationLabel}
                onStartFlow={handleStartGuidedFlow}
                isBusy={isLoadingQuestions}
                onOpenVoiceModal={handleOpenVoiceModal}
                onOpenResearchModal={() => setResearchModalOpen(true)}
                onOpenDocsModal={() => setDocsModalOpen(true)}
              />
            )}

            {researchStage === 'clarifying' && (
              <ClarificationStep
                query={activeQuery}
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

            {researchStage === 'investigating' && (
              <div className="space-y-4">
                <ResearchProgressView
                  query={activeQuery}
                  steps={progressSteps}
                  decisionMeta={decisionMeta}
                  onCancel={researchError ? undefined : handleResetToHome}
                />

                {researchError && (
                  <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 space-y-3">
                    <div className="flex items-start gap-2 text-rose-800 dark:text-rose-200 text-sm font-bold">
                      <AlertCircle className="w-5 h-5 shrink-0" />
                      <span>調査処理中にエラーが発生しました</span>
                    </div>
                    <p className="text-xs text-rose-700 dark:text-rose-300">{researchError}</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleBeginInvestigation(false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>再試行する</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleResetToHome}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>入力画面に戻る</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {researchStage === 'results' && currentReport && (
              <ResearchWorkspaceView
                report={currentReport}
                currentView={currentView}
                onViewChange={setCurrentView}
                targetLanguage={targetLanguage}
                canvasItems={canvasItems}
                onSaveReportToCanvas={handleSaveReportToCanvas}
                onAddToCanvas={handleAddToCanvas}
                onSummarizeCard={(c) => setSummaryCard(c)}
                onBackToHome={handleResetToHome}
              />
            )}
          </div>

          <div
            className={`w-full lg:w-[34%] shrink-0 lg:sticky self-start z-20 ${
              researchStage !== 'home' ? 'top-[128px]' : 'top-[84px]'
            }`}
          >
            <ActionCanvas
              items={canvasItems}
              targetLanguage={targetLanguage}
              onRemoveItem={handleRemoveFromCanvas}
              onClearCanvas={handleClearCanvas}
              onDropCard={handleAddToCanvas}
              onOpenSavedReport={handleOpenSavedReport}
              isSearchActive={researchStage !== 'home'}
            />
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/80 py-3.5 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>Axovara — 対話型リサーチ＆根拠統合エンジン（試験版）</span>
          <span>掘り下げ質問 · 公式サイト・論文優先探索 · 引用分離レポート · MD/PDF出力</span>
        </div>
      </footer>

      {/* Modals & Drawers */}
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
          handleStartGuidedFlow(q);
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

      <ChatbotDrawer
        isOpen={chatDrawerOpen}
        onClose={() => setChatDrawerOpen(false)}
        targetLanguage={targetLanguage}
        activeCards={contextCardsForDrawer}
        canvasItems={canvasItems}
      />
    </div>
  );
}
