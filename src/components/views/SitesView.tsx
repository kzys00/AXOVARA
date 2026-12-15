import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  Search,
} from 'lucide-react';
import {
  CanvasItem,
  SearchResultCard,
  SiteSearchItem,
  SitesSearchResult,
  SupportedLanguageCode,
} from '../../types/search';
import { getUiText } from '../../utils/i18n';
import { APP_MODE_CONFIG } from '../../utils/modeConfig';

interface SitesViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  onSearch: (q: string) => void;
  onLoadMoreSites?: () => Promise<void>;
  result: SitesSearchResult | null;
  isLoading: boolean;
  error: string | null;
  canvasItems: CanvasItem[];
  onAddToCanvas: (card: SearchResultCard) => void;
  onBackToHome: () => void;
  targetLanguage: SupportedLanguageCode;
}

function highlightKeywords(text: string, keywords: string[]): React.ReactNode {
  const cleanKeywords = keywords.filter((k) => k && k.trim().length >= 2);
  if (!text || cleanKeywords.length === 0) return text;
  const escaped = cleanKeywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, i) =>
    regex.test(part) ? (
      <mark
        key={i}
        className="bg-teal-100 dark:bg-teal-900/50 text-slate-900 dark:text-white px-0.5 rounded font-semibold"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

export const SitesView: React.FC<SitesViewProps> = ({
  query,
  onQueryChange,
  onSearch,
  onLoadMoreSites,
  result,
  isLoading,
  error,
  canvasItems,
  onAddToCanvas,
  onBackToHome,
  targetLanguage,
}) => {
  const ui = getUiText(targetLanguage);
  const modeCfg = APP_MODE_CONFIG.sites;
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const handleSaveSite = (site: SiteSearchItem) => {
    onAddToCanvas({
      id: site.id,
      title: site.title,
      originalTitle: site.title,
      source: site.siteName,
      sourceType: 'official',
      url: site.url,
      lens: ['all'],
      credibilityScore: 86,
      snippet: site.excerpt,
      keyPoints: [site.excerpt],
      tags: ['SITES', site.domain],
    });
  };

  return (
    <section className="space-y-4">
      {/* Top Search Bar */}
      <div className={`p-4 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-3`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-teal-600 dark:hover:text-teal-300 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{ui.backToHome}</span>
          </button>

          <span className="text-xs font-['Outfit'] tracking-wide text-teal-700 dark:text-teal-300 font-bold">
            {ui.sitesBanner}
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
              className={`w-full pl-10 pr-4 py-2.5 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} focus:border-teal-500 text-sm text-slate-900 dark:text-slate-100 focus:outline-none`}
            />
          </div>
          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            className={`px-4 py-2.5 rounded-xl ${modeCfg.accentBg} ${modeCfg.accentBgHover} disabled:opacity-50 text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-all cursor-pointer`}
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
            <span>{modeCfg.actionLabel[targetLanguage] || modeCfg.actionLabel.ja}</span>
          </button>
        </form>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className={`py-16 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} flex flex-col items-center justify-center gap-3 text-center px-6`}>
          <Loader2 className="w-8 h-8 animate-spin text-teal-600 dark:text-teal-400" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {query}
              {ui.sitesLoadingTitle}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {ui.sitesLoadingDesc}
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

      {/* Google-style Vertical Web Search List */}
      {result && !isLoading && (
        <div className={`p-4 sm:p-6 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-5`}>
          <div className={`text-xs text-slate-500 dark:text-slate-400 pb-3 border-b ${modeCfg.cardBorder} flex items-center justify-between`}>
            <span>
              {ui.sitesResultsLabel}{' '}
              <strong className="text-slate-800 dark:text-slate-200">{result.query}</strong>
            </span>
            <span className="tabular-nums font-mono font-semibold text-teal-700 dark:text-teal-300">
              {result.items.length} {ui.sitesCountUnit}
            </span>
          </div>

          {result.items.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {ui.sitesEmpty}
            </div>
          ) : (
            <div className="space-y-5">
              <div className={`divide-y ${modeCfg.cardBorder} space-y-5`}>
                {result.items.map((site, idx) => {
                  const isSaved = canvasItems.some((c) => c.id === site.id || c.url === site.url);
                  return (
                    <article key={site.id} className={idx > 0 ? 'pt-5 space-y-1.5' : 'space-y-1.5'}>
                      {/* サイト名 + URL */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{site.siteName}</span>
                          </div>
                          <a
                            href={site.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 hover:underline break-all"
                          >
                            {site.url}
                          </a>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSaveSite(site)}
                          disabled={isSaved}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            isSaved
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300'
                              : `${modeCfg.cardMutedSurface} hover:bg-teal-50 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border ${modeCfg.cardBorder}`
                          }`}
                        >
                          {isSaved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                          <span>{isSaved ? ui.addedToCanvas : ui.addToCanvas}</span>
                        </button>
                      </div>

                      {/* クリック可能なページタイトル */}
                      <h2 className="text-base sm:text-lg font-bold text-teal-700 dark:text-teal-300 leading-snug">
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline inline-flex items-center gap-1.5"
                        >
                          <span>{site.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        </a>
                      </h2>

                      {/* キーワードに適する部分の書抜 */}
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {highlightKeywords(site.excerpt, site.matchedKeywords)}
                      </p>
                    </article>
                  );
                })}
              </div>

              {onLoadMoreSites && result.hasMore !== false && (
                <div className={`pt-4 border-t ${modeCfg.cardBorder} flex justify-center`}>
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={async () => {
                      if (isLoadingMore) return;
                      setIsLoadingMore(true);
                      try {
                        await onLoadMoreSites();
                      } finally {
                        setIsLoadingMore(false);
                      }
                    }}
                    className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} hover:border-teal-400 dark:hover:border-teal-500 text-xs sm:text-sm font-bold text-teal-700 dark:text-teal-300 transition-all disabled:opacity-50 cursor-pointer`}
                  >
                    {isLoadingMore ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>{isLoadingMore ? ui.sitesLoadingMore : ui.sitesLoadMore}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
