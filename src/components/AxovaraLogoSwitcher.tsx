import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AppMode } from '../types/search';
import { APP_MODE_CONFIG, APP_MODE_ORDER } from '../utils/modeConfig';

interface AxovaraLogoSwitcherProps {
  mode: AppMode;
  direction: 1 | -1;
  onStepMode: (step: 1 | -1) => void;
  onSelectMode?: (mode: AppMode) => void;
  onLogoClick?: () => void;
  variant?: 'header' | 'hero';
  betaBadge?: string;
}

export const AxovaraLogoSwitcher: React.FC<AxovaraLogoSwitcherProps> = ({
  mode,
  direction,
  onStepMode,
  onSelectMode,
  onLogoClick,
  variant = 'header',
  betaBadge,
}) => {
  const cfg = APP_MODE_CONFIG[mode];
  const isHero = variant === 'hero';

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <div
        className={`inline-flex items-center ${isHero ? 'gap-3 sm:gap-5' : 'gap-1.5 sm:gap-2'}`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onStepMode(-1);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            onStepMode(1);
          }
        }}
      >
        <button
          type="button"
          onClick={() => onStepMode(-1)}
          aria-label="前のメニューへ切り替え"
          title="前のメニュー (<)"
          className={`flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0 ${
            isHero ? 'w-10 h-10 sm:w-11 sm:h-11 shadow-sm' : 'w-8 h-8'
          }`}
        >
          <ChevronLeft className={isHero ? 'w-5 h-5' : 'w-4 h-4'} />
        </button>

        <button
          type="button"
          onClick={onLogoClick}
          className={`flex items-center ${isHero ? 'gap-3' : 'gap-2.5'} text-left group cursor-pointer shrink-0 select-none`}
          title="ホームに戻る"
        >
          <motion.div
            key={`logo-icon-${mode}`}
            initial={{ rotate: direction * -14, scale: 0.92 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className={`rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 flex items-center justify-center transition-colors ${
              isHero ? 'w-14 h-14 shadow-sm' : 'w-9 h-9'
            }`}
          >
            <img
              src="/assets/aistudio/Aether_Logo_a783cb4f.svg"
              alt="Axovara Logo"
              className="w-full h-full object-contain"
            />
          </motion.div>

          <div className="flex flex-col items-start leading-none">
            <div className="flex items-center gap-2">
              <span
                className={`font-black tracking-wide text-slate-900 dark:text-white font-['Outfit'] ${
                  isHero ? 'text-3xl sm:text-4xl' : 'text-base sm:text-lg'
                }`}
              >
                AXOVARA
              </span>
              {betaBadge && (
                <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800 px-2 py-0.5 rounded-md whitespace-nowrap">
                  {betaBadge}
                </span>
              )}
            </div>

            {/* Animated [MODE] directly beneath AXOVARA */}
            <div className={`relative overflow-hidden ${isHero ? 'h-6 min-w-[140px] mt-1' : 'h-4 min-w-[98px] mt-0.5'}`}>
              <AnimatePresence mode="wait" initial={false} custom={direction}>
                <motion.span
                  key={mode}
                  custom={direction}
                  initial={{ x: direction * 22, opacity: 0, scale: 0.96 }}
                  animate={{ x: 0, opacity: 1, scale: 1 }}
                  exit={{ x: direction * -22, opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className={`block font-mono font-extrabold tracking-[0.2em] whitespace-nowrap ${cfg.bracketColor} ${
                    isHero ? 'text-xs sm:text-sm' : 'text-[10px]'
                  }`}
                >
                  {cfg.bracketText}
                </motion.span>
              </AnimatePresence>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onStepMode(1)}
          aria-label="次のメニューへ切り替え"
          title="次のメニュー (>)"
          className={`flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0 ${
            isHero ? 'w-10 h-10 sm:w-11 sm:h-11 shadow-sm' : 'w-8 h-8'
          }`}
        >
          <ChevronRight className={isHero ? 'w-5 h-5' : 'w-4 h-4'} />
        </button>
      </div>

      {/* Subtle clickable mode indicator row on Hero */}
      {isHero && onSelectMode && (
        <div className="flex items-center justify-center gap-1.5 flex-wrap" role="tablist" aria-label="Axovara メニューモード">
          {APP_MODE_ORDER.map((m) => {
            const mCfg = APP_MODE_CONFIG[m];
            const active = m === mode;
            return (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectMode(m)}
                className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold tracking-wider transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? `${mCfg.accentBg} text-white shadow-sm`
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                }`}
              >
                {mCfg.bracketText}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
