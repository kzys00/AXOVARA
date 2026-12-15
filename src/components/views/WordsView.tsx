import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  Loader2,
  Search,
} from 'lucide-react';
import {
  CanvasItem,
  SearchResultCard,
  SupportedLanguageCode,
  WordsSearchResult,
} from '../../types/search';
import { getUiText } from '../../utils/i18n';
import { APP_MODE_CONFIG } from '../../utils/modeConfig';
import { WordEntryCard } from '../WordEntryCard';

interface WordsViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  onSearch: (q: string) => void;
  result: WordsSearchResult | null;
  isLoading: boolean;
  error: string | null;
  canvasItems: CanvasItem[];
  onAddToCanvas: (card: SearchResultCard) => void;
  onBackToHome: () => void;
  targetLanguage: SupportedLanguageCode;
}

export const WordsView: React.FC<WordsViewProps> = ({
  query,
  onQueryChange,
  onSearch,
  result,
  isLoading,
  error,
  canvasItems,
  onAddToCanvas,
  onBackToHome,
  targetLanguage,
}) => {
  const ui = getUiText(targetLanguage);
  const modeCfg = APP_MODE_CONFIG.words;

  return (
    <section className="space-y-4">
      {/* Top Search Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{ui.backToHome}</span>
          </button>

          <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 font-bold">
            {ui.wordsBanner}
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) onSearch(query.trim());
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={modeCfg.placeholder[targetLanguage] || modeCfg.placeholder.ja}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-emerald-500 text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />}
            <span>{modeCfg.actionLabel[targetLanguage] || modeCfg.actionLabel.ja}</span>
          </button>
        </form>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="py-16 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-3 text-center px-6">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-600 dark:text-emerald-400" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {query}
              {ui.wordsLoadingTitle}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {ui.wordsLoadingDesc}
            </p>
          </div>
        </div>
      )}

      {/* Error */}
      {error && !isLoading && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs sm:text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Structured Word Entries */}
      {result && !isLoading && (
        <div className="space-y-4">
          {result.entries.map((entry) => (
            <WordEntryCard
              key={entry.id}
              entry={entry}
              targetLanguage={targetLanguage}
              canvasItems={canvasItems}
              onAddToCanvas={onAddToCanvas}
              onSelectRelatedWord={(rw) => {
                onQueryChange(rw);
                onSearch(rw);
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
};
