import React from 'react';
import {
  Bot,
  Clock,
  FileSpreadsheet,
  Globe,
  Languages,
  Loader2,
  Mic,
  Microscope,
  Moon,
  RotateCcw,
  Sun,
} from 'lucide-react';
import { ResearchStage, SupportedLanguageCode } from '../types/search';
import { ThemeMode } from '../utils/theme';
import { getUiText, SUPPORTED_LANGUAGES } from '../utils/i18n';

interface HeaderProps {
  researchStage: ResearchStage;
  activeQuery: string;
  targetLanguage: SupportedLanguageCode;
  onLanguageChange: (lang: SupportedLanguageCode) => void;
  isTranslating: boolean;
  isDark: boolean;
  themeMode: ThemeMode;
  onCycleThemeMode: () => void;
  onResetToHome: () => void;
  onOpenVoiceModal: (mode: 'voice' | 'translate') => void;
  onOpenDocsModal: () => void;
  onOpenResearchModal: () => void;
  onOpenChatDrawer: () => void;
}

const FLOW_STAGES: { id: ResearchStage; label: string }[] = [
  { id: 'home', label: '1. 資料・テーマ入力' },
  { id: 'clarifying', label: '2. AI確認質問' },
  { id: 'investigating', label: '3. 芋づる式調査' },
  { id: 'results', label: '4. 3タブ確認' },
];

export const Header: React.FC<HeaderProps> = ({
  researchStage,
  activeQuery,
  targetLanguage,
  onLanguageChange,
  isTranslating,
  isDark,
  themeMode,
  onCycleThemeMode,
  onResetToHome,
  onOpenVoiceModal,
  onOpenDocsModal,
  onOpenResearchModal,
  onOpenChatDrawer,
}) => {
  const ui = getUiText(targetLanguage);
  const currentIdx = FLOW_STAGES.findIndex((s) => s.id === researchStage);

  return (
    <header className="border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/90 backdrop-blur-md sticky top-0 z-30 transition-colors">
      <div className="max-w-[1600px] mx-auto px-4 py-3 sm:px-6 space-y-2.5">
        {/* Top Row: Brand + Global Tools */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onResetToHome}
            className="flex items-center gap-2.5 text-left group cursor-pointer shrink-0"
            title="ホームに戻る"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 flex items-center justify-center group-hover:border-cyan-500 transition-colors">
              <img
                src="/assets/aistudio/Aether_Logo_a783cb4f.svg"
                alt="Axovara Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold tracking-wide text-slate-900 dark:text-white font-['Outfit']">
                  AXOVARA
                </span>
                <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800 px-2 py-0.5 rounded-md">
                  {ui.betaBadge}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden lg:block">
                {ui.tagline}
              </p>
            </div>
          </button>

          {/* Compact Utility Toolbar */}
          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => onOpenVoiceModal('voice')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-cyan-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Mic className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>{ui.voiceSearch}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenVoiceModal('translate')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-cyan-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Languages className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span className="hidden sm:inline">{ui.liveTranslate}</span>
            </button>

            <button
              type="button"
              onClick={onOpenResearchModal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-cyan-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Microscope className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span className="hidden md:inline">{ui.deepResearch}</span>
            </button>

            <button
              type="button"
              onClick={onOpenDocsModal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-cyan-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden md:inline">{ui.docAnalysis}</span>
            </button>

            <button
              type="button"
              onClick={onOpenChatDrawer}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>{ui.aiChat}</span>
            </button>

            {/* Language Selector */}
            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0">
              {isTranslating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-600 dark:text-cyan-400" />
              ) : (
                <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              )}
              <select
                value={targetLanguage}
                onChange={(e) => onLanguageChange(e.target.value as SupportedLanguageCode)}
                aria-label="表示・自動翻訳言語を選択"
                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option
                    key={lang.code}
                    value={lang.code}
                    className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    {lang.nativeLabel}
                  </option>
                ))}
              </select>
            </div>

            {/* Theme Mode Toggle */}
            <button
              type="button"
              onClick={onCycleThemeMode}
              aria-label="テーマ切替"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 text-xs font-medium whitespace-nowrap shrink-0"
              title={`現在: ${themeMode === 'auto' ? '時間自動' : themeMode === 'light' ? 'ライト' : 'ダーク'}`}
            >
              {themeMode === 'auto' ? (
                <>
                  <Clock className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                  {isDark ? (
                    <Moon className="w-3.5 h-3.5 text-indigo-400" />
                  ) : (
                    <Sun className="w-3.5 h-3.5 text-amber-500" />
                  )}
                </>
              ) : themeMode === 'light' ? (
                <Sun className="w-3.5 h-3.5 text-amber-500" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-indigo-400" />
              )}
            </button>
          </div>
        </div>

        {/* Guided Flow Progress Bar (when beyond home screen) */}
        {researchStage !== 'home' && (
          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-3 flex-wrap text-xs">
            <div className="flex items-center gap-2 overflow-x-auto">
              {FLOW_STAGES.map((st, idx) => {
                const isDone = idx < currentIdx;
                const isActive = idx === currentIdx;
                return (
                  <React.Fragment key={st.id}>
                    {idx > 0 && <span className="text-slate-300 dark:text-slate-700">/</span>}
                    <span
                      className={`whitespace-nowrap font-semibold ${
                        isActive
                          ? 'text-cyan-700 dark:text-cyan-400'
                          : isDone
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {st.label}
                    </span>
                  </React.Fragment>
                );
              })}
              {activeQuery && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-slate-700 dark:text-slate-300 truncate max-w-[300px] font-medium">
                    「{activeQuery}」
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onResetToHome}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-cyan-600 dark:hover:text-cyan-400 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>新しい調査を始める</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
