import React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Compass,
  Loader2,
  MapPin,
} from 'lucide-react';
import { SupportedLanguageCode } from '../types/search';
import { getUiText } from '../utils/i18n';
import { APP_MODE_CONFIG } from '../utils/modeConfig';

export interface ResearchProgressStep {
  id: string;
  status: 'running' | 'done';
  label: string;
  detail?: string;
}

interface ResearchProgressViewProps {
  query: string;
  targetLanguage?: SupportedLanguageCode;
  steps: ResearchProgressStep[];
  decisionMeta?: {
    needsMaps: boolean;
    topicDomain: string;
    expertiseLevel: string;
  } | null;
  onCancel?: () => void;
}

export const ResearchProgressView: React.FC<ResearchProgressViewProps> = ({
  query,
  targetLanguage = 'ja',
  steps,
  decisionMeta,
  onCancel,
}) => {
  const ui = getUiText(targetLanguage);
  const modeCfg = APP_MODE_CONFIG.research;

  return (
    <section className={`p-6 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-5 shadow-sm`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-start gap-3">
          <div className={`p-2.5 rounded-xl ${modeCfg.softBadgeBg} border ${modeCfg.softBadgeBorder} ${modeCfg.accentText}`}>
            <Compass className="w-6 h-6 animate-spin" style={{ animationDuration: '4s' }} />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {ui.progressStepLabel}
            </p>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              {query}
              {ui.progressHeadingSuffix}
            </h2>
          </div>
        </div>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-700 dark:text-slate-200 text-xs font-semibold shrink-0 transition-colors cursor-pointer`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{ui.progressCancel}</span>
          </button>
        )}
      </div>

      {decisionMeta && (
        <div className={`flex items-center flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-300 px-3.5 py-2.5 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder}`}>
          <span>
            {ui.expertiseLabel}:{' '}
            <strong className="text-slate-900 dark:text-white">
              {decisionMeta.expertiseLevel === 'beginner'
                ? ui.levelBeginner
                : decisionMeta.expertiseLevel === 'expert'
                ? ui.levelExpert
                : ui.levelIntermediate}
            </strong>
          </span>
          <span>·</span>
          <span>{decisionMeta.topicDomain}</span>
          {decisionMeta.needsMaps && (
            <>
              <span>·</span>
              <span className={`inline-flex items-center gap-1 ${modeCfg.accentText} font-semibold`}>
                <MapPin className="w-3.5 h-3.5" />
                Google Maps
              </span>
            </>
          )}
        </div>
      )}

      <div className="space-y-3">
        {steps.length === 0 ? (
          <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300 py-4">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600 dark:text-indigo-400" />
            <span>{ui.progressPipelineStarting}</span>
          </div>
        ) : (
          steps.map((step) => (
            <div
              key={step.id}
              className={`flex items-start gap-3 p-3.5 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder}`}
            >
              {step.status === 'running' ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {step.label}
                </div>
                {step.detail && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {step.detail}
                  </p>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
};
