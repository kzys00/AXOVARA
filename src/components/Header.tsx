import React from 'react';
import {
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
import { AppMode, ResearchStage, SupportedLanguageCode } from '../types/search';
import { ThemeMode } from '../utils/theme';
import { getUiText, SUPPORTED_LANGUAGES } from '../utils/i18n';
import { APP_MODE_CONFIG } from '../utils/modeConfig';
import { AxovaraLogoSwitcher } from './AxovaraLogoSwitcher';

interface HeaderProps {
  appMode: AppMode;
  modeDirection: 1 | -1;
  onStepMode: (step: 1 | -1) => void;
  onSelectMode: (mode: AppMode) => void;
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
}

export const Header: React.FC<HeaderProps> = ({
  appMode,
  modeDirection,
  onStepMode,
  onSelectMode,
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
}) => {
  const ui = getUiText(targetLanguage);
  const modeCfg = APP_MODE_CONFIG[appMode];

  const flowStages: { id: ResearchStage; label: string }[] = [
    { id: 'home', label: ui.stage1 },
    { id: 'clarifying', label: ui.stage2 },
    { id: 'investigating', label: ui.stage3 },
    { id: 'results', label: ui.stage4 },
  ];
  const currentIdx = flowStages.findIndex((s) => s.id === researchStage);

  return (
    <header
      className={`border-b ${modeCfg.cardBorder} ${
        isDark ? modeCfg.headerBgDark : modeCfg.headerBgLight
      } backdrop-blur-md sticky top-0 z-30 transition-colors duration-300 relative`}
    >
      <div className="max-w-[1600px] mx-auto px-4 py-2.5 sm:px-6 space-y-2.5">
        {/* Top Row: Animated < AXOVARA MODE > + Global Tools */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <AxovaraLogoSwitcher
            mode={appMode}
            direction={modeDirection}
            onStepMode={onStepMode}
            onSelectMode={onSelectMode}
            onLogoClick={onResetToHome}
            variant="header"
            betaBadge={ui.betaBadge}
          />

          {/* Compact Utility Toolbar */}
          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => onOpenVoiceModal('voice')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${modeCfg.cardSurface} hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border ${modeCfg.cardBorder} transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
            >
              <Mic className={`w-3.5 h-3.5 ${modeCfg.accentText}`} />
              <span>{ui.voiceSearch}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenVoiceModal('translate')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${modeCfg.cardSurface} hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border ${modeCfg.cardBorder} transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
            >
              <Languages className={`w-3.5 h-3.5 ${modeCfg.accentText}`} />
              <span className="hidden sm:inline">{ui.liveTranslate}</span>
            </button>

            <button
              type="button"
              onClick={onOpenResearchModal}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${modeCfg.cardSurface} hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border ${modeCfg.cardBorder} transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
            >
              <Microscope className={`w-3.5 h-3.5 ${modeCfg.accentText}`} />
              <span className="hidden md:inline">{ui.deepResearch}</span>
            </button>

            <button
              type="button"
              onClick={onOpenDocsModal}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${modeCfg.cardSurface} hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border ${modeCfg.cardBorder} transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
            >
              <FileSpreadsheet className={`w-3.5 h-3.5 ${modeCfg.accentText}`} />
              <span className="hidden md:inline">{ui.docAnalysis}</span>
            </button>

            {/* Language Selector */}
            <div
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg ${modeCfg.cardSurface} border ${modeCfg.cardBorder} shrink-0`}
            >
              {isTranslating ? (
                <Loader2 className={`w-3.5 h-3.5 animate-spin ${modeCfg.accentText}`} />
              ) : (
                <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              )}
              <select
                value={targetLanguage}
                onChange={(e) => onLanguageChange(e.target.value as SupportedLanguageCode)}
                aria-label="Language"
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
              aria-label="Theme"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${modeCfg.cardSurface} hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border ${modeCfg.cardBorder} text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer`}
              title={themeMode}
            >
              {themeMode === 'auto' ? (
                <>
                  <Clock className={`w-3.5 h-3.5 ${modeCfg.accentText}`} />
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

        {/* Guided Flow Progress Bar (Research mode beyond home screen) */}
        {appMode === 'research' && researchStage !== 'home' && (
          <div className={`pt-2 border-t ${modeCfg.cardBorder} flex items-center justify-between gap-3 flex-wrap text-xs`}>
            <div className="flex items-center gap-2 overflow-x-auto">
              {flowStages.map((st, idx) => {
                const isDone = idx < currentIdx;
                const isActive = idx === currentIdx;
                return (
                  <React.Fragment key={st.id}>
                    {idx > 0 && <span className="text-slate-300 dark:text-slate-700">/</span>}
                    <span
                      className={`whitespace-nowrap font-semibold ${
                        isActive
                          ? modeCfg.accentText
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
                    {activeQuery}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onResetToHome}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{ui.newResearch}</span>
            </button>
          </div>
        )}
      </div>

      {/* Subtle mode-colored accent hairline */}
      <div
        className={`h-[2px] w-full bg-gradient-to-r from-transparent ${modeCfg.headerAccentLine} to-transparent transition-colors duration-300`}
      />
    </header>
  );
};
