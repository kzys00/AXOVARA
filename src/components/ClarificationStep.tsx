import React from 'react';
import {
  ClarificationQuestion,
  SupportedLanguageCode,
} from '../types/search';
import { getUiText } from '../utils/i18n';
import { APP_MODE_CONFIG } from '../utils/modeConfig';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  HelpCircle,
  Loader2,
  RotateCcw,
  SkipForward,
} from 'lucide-react';

interface ClarificationStepProps {
  query: string;
  targetLanguage?: SupportedLanguageCode;
  attachedFileName?: string;
  questions: ClarificationQuestion[];
  answers: Record<string, string[]>;
  customNote: string;
  isLoadingQuestions: boolean;
  error: string | null;
  onSelectOption: (questionId: string, label: string, multiSelect?: boolean) => void;
  onCustomNoteChange: (note: string) => void;
  onStartResearch: (skipQuestions?: boolean) => void;
  onRetry?: () => void;
  onBackToHome: () => void;
}

const CATEGORY_LABELS: Record<SupportedLanguageCode, Record<string, string>> = {
  ja: {
    expertise: 'くわしさのレベル',
    direction: 'とくに知りたいこと',
    depth: '時間と丁寧さ（検索量・質）',
    scope: 'くらべ方・範囲',
  },
  en: {
    expertise: 'Detail Level',
    direction: 'Focus Area',
    depth: 'Time & Depth',
    scope: 'Scope & Comparison',
  },
  zh: {
    expertise: '讲解深度',
    direction: '重点方向',
    depth: '检索时长与深度',
    scope: '范围与对比',
  },
  ko: {
    expertise: '설명 수준',
    direction: '중점 분야',
    depth: '검색 시간 및 깊이',
    scope: '범위 및 비교',
  },
  es: {
    expertise: 'Nivel de detalle',
    direction: 'Enfoque',
    depth: 'Tiempo y profundidad',
    scope: 'Alcance',
  },
  fr: {
    expertise: 'Niveau de détail',
    direction: 'Axe prioritaire',
    depth: 'Temps et profondeur',
    scope: 'Périmètre',
  },
  de: {
    expertise: 'Detailgrad',
    direction: 'Schwerpunkt',
    depth: 'Zeit & Tiefe',
    scope: 'Umfang',
  },
};

export const ClarificationStep: React.FC<ClarificationStepProps> = ({
  query,
  targetLanguage = 'ja',
  attachedFileName,
  questions,
  answers,
  customNote,
  isLoadingQuestions,
  error,
  onSelectOption,
  onCustomNoteChange,
  onStartResearch,
  onRetry,
  onBackToHome,
}) => {
  const ui = getUiText(targetLanguage);
  const modeCfg = APP_MODE_CONFIG.research;
  const catMap = CATEGORY_LABELS[targetLanguage] || CATEGORY_LABELS.ja;
  const answeredCount = questions.filter((q) => (answers[q.id] || []).length > 0).length;

  return (
    <section className="space-y-5 py-2">
      {/* Step Header */}
      <div className={`p-5 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-3 shadow-sm`}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{ui.backToInput}</span>
          </button>

          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {ui.clarifyBadge} ({answeredCount} / {questions.length || 0})
          </span>
        </div>

        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
            {query}
            {ui.clarifyHeadingSuffix}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {ui.clarifyDesc}
          </p>
          {attachedFileName && (
            <div className={`inline-flex items-center gap-1.5 text-xs ${modeCfg.accentText} font-medium pt-1`}>
              <FileText className="w-3.5 h-3.5" />
              <span>{attachedFileName}</span>
            </div>
          )}
        </div>
      </div>

      {isLoadingQuestions && (
        <div className={`py-16 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} flex flex-col items-center justify-center gap-3 text-center px-6`}>
          <Loader2 className="w-8 h-8 animate-spin text-indigo-600 dark:text-indigo-400" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {ui.clarifyLoadingTitle}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {ui.clarifyLoadingDesc}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-sm text-rose-800 dark:text-rose-200 space-y-2.5">
          <p className="font-bold">{ui.clarifyErrorTitle}</p>
          <p className="text-xs leading-relaxed">{error}</p>
          <div className="flex items-center flex-wrap gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 hover:bg-rose-100/60 text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{ui.clarifyRetry}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onStartResearch(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white text-xs font-semibold cursor-pointer`}
            >
              <span>{ui.clarifySkipToSearch}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {!isLoadingQuestions && questions.length > 0 && (
        <div className="space-y-4">
          {questions.map((q, idx) => {
            const selected = answers[q.id] || [];
            return (
              <div
                key={q.id}
                className={`p-5 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-3 shadow-sm`}
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className={`font-semibold ${modeCfg.accentText} flex items-center gap-1.5`}>
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>
                      {idx + 1}. {catMap[q.category] || catMap.direction}
                    </span>
                  </span>
                  <span>{q.multiSelect ? ui.clarifyMultiSelect : ui.clarifySingleSelect}</span>
                </div>

                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                  {q.question}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {q.options.map((opt) => {
                    const isSelected = selected.includes(opt.label);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onSelectOption(q.id, opt.label, q.multiSelect)}
                        className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer ${
                          isSelected
                            ? `${modeCfg.softBadgeBg} border-indigo-500 text-slate-900 dark:text-white ring-1 ring-indigo-500/20`
                            : `${modeCfg.cardMutedSurface} ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-800 dark:text-slate-200`
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            isSelected
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'border-indigo-300/80 dark:border-indigo-800 bg-white dark:bg-[#080d1f]'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold leading-snug">
                            {opt.label}
                          </div>
                          {opt.description && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {opt.description}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Optional Extra Guidance */}
          <div className={`p-4 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-2 shadow-sm`}>
            <label
              htmlFor="clarification-note"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              {ui.clarifyNoteLabel}
            </label>
            <input
              id="clarification-note"
              type="text"
              value={customNote}
              onChange={(e) => onCustomNoteChange(e.target.value)}
              placeholder={ui.clarifyNotePlaceholder}
              className={`w-full px-3.5 py-2.5 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500`}
            />
          </div>

          {/* Action Footer */}
          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <button
              type="button"
              onClick={() => onStartResearch(true)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer`}
            >
              <SkipForward className="w-4 h-4" />
              <span>{ui.clarifySkipFooter}</span>
            </button>

            <button
              type="button"
              onClick={() => onStartResearch(false)}
              className={`inline-flex items-center gap-2 px-6 py-3 rounded-xl ${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer shadow-sm`}
            >
              <span>{ui.clarifyStartButton}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
