import React from 'react';
import type { User } from 'firebase/auth';
import {
  Clock,
  Cloud,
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

const SIGN_IN_LABELS: Record<SupportedLanguageCode, { signIn: string; syncing: string }> = {
  ja: { signIn: 'Googleでログイン', syncing: '同期中' },
  en: { signIn: 'Sign in with Google', syncing: 'Synced' },
  zh: { signIn: 'Google 登录', syncing: '已同步' },
  ko: { signIn: 'Google 로그인', syncing: '동기화됨' },
  es: { signIn: 'Iniciar con Google', syncing: 'Sincronizado' },
  fr: { signIn: 'Connexion Google', syncing: 'Synchronisé' },
  de: { signIn: 'Mit Google anmelden', syncing: 'Synchron' },
};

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
  user: User | null;
  isAuthBusy: boolean;
  onSignIn: () => Promise<void>;
  onOpenAccountModal: () => void;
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
  user,
  isAuthBusy,
  onSignIn,
  onOpenAccountModal,
}) => {
  const ui = getUiText(targetLanguage);
  const authTxt = SIGN_IN_LABELS[targetLanguage] || SIGN_IN_LABELS.ja;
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

            {/* Google Account Login / Cross-Device Sync Chip */}
            {user ? (
              <button
                type="button"
                onClick={onOpenAccountModal}
                aria-label={user.displayName || user.email || authTxt.syncing}
                className={`inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-lg ${modeCfg.cardSurface} hover:bg-black/5 dark:hover:bg-white/10 border ${modeCfg.cardBorder} text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer transition-colors`}
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Google'}
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-md object-cover"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-md bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">
                    {(user.displayName || user.email || 'A').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="hidden sm:inline max-w-[110px] truncate">
                  {user.displayName || user.email?.split('@')[0]}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                  <Cloud className="w-3 h-3" />
                  <span className="hidden md:inline">{authTxt.syncing}</span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isAuthBusy}
                onClick={() => {
                  void onSignIn();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 dark:border-slate-600 shadow-sm text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors"
              >
                {isAuthBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                ) : (
                  <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                )}
                <span>{authTxt.signIn}</span>
              </button>
            )}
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
