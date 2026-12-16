import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  CanvasItem,
  PictureItem,
  PicturesSearchResult,
  PictureTabGroup,
  SupportedLanguageCode,
} from '../../types/search';
import { getUiText } from '../../utils/i18n';
import { APP_MODE_CONFIG } from '../../utils/modeConfig';

interface PicturesViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  onSearch: (q: string) => void;
  onAddCustomTab: (addedKeyword: string) => Promise<void>;
  onLoadMorePictures?: (tabId: string) => Promise<void>;
  result: PicturesSearchResult | null;
  isLoading: boolean;
  error: string | null;
  canvasItems: CanvasItem[];
  onSavePictureToCanvas: (pic: PictureItem, queryContext: string) => void;
  onBackToHome: () => void;
  targetLanguage: SupportedLanguageCode;
}

export const PicturesView: React.FC<PicturesViewProps> = ({
  query,
  onQueryChange,
  onSearch,
  onAddCustomTab,
  onLoadMorePictures,
  result,
  isLoading,
  error,
  canvasItems,
  onSavePictureToCanvas,
  onBackToHome,
  targetLanguage,
}) => {
  const ui = getUiText(targetLanguage);
  const modeCfg = APP_MODE_CONFIG.pictures;

  const [activeTabId, setActiveTabId] = useState<string>('tab-base');
  const [customSuffix, setCustomSuffix] = useState('');
  const [isAddingTab, setIsAddingTab] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [lightboxPic, setLightboxPic] = useState<PictureItem | null>(null);

  useEffect(() => {
    if (result?.tabs && result.tabs.length > 0) {
      setActiveTabId((prev) =>
        result.tabs.some((t) => t.id === prev) ? prev : result.tabs[0].id
      );
    }
  }, [result]);

  const activeTab: PictureTabGroup | undefined =
    result?.tabs.find((t) => t.id === activeTabId) || result?.tabs[0];

  const isSavedInCanvas = (picId: string, imageUrl: string) =>
    canvasItems.some((c) => c.id === picId || (c.imageUrl && c.imageUrl === imageUrl));

  const handleAddTabSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const word = customSuffix.trim();
    if (!word || isAddingTab || !result?.query) return;
    setIsAddingTab(true);
    try {
      await onAddCustomTab(word);
      setCustomSuffix('');
    } finally {
      setIsAddingTab(false);
    }
  };

  const handleDragStart = (e: React.DragEvent, pic: PictureItem) => {
    const payload = {
      id: pic.id,
      title: pic.title,
      source: pic.sourceTitle || pic.domain,
      snippet: `${activeTab?.label || result?.query || ''} (${pic.domain})`,
      keyPoints: [pic.license ? `${pic.license}` : `${pic.domain}`],
      lens: ['all'],
      tags: [result?.query || 'image'],
      url: pic.sourceUrl,
      imageUrl: pic.thumbnailUrl || pic.imageUrl,
      thumbnailUrl: pic.thumbnailUrl || pic.imageUrl,
      itemType: 'image',
    };
    e.dataTransfer.setData('application/json', JSON.stringify(payload));
  };

  return (
    <section className="space-y-4">
      {/* Top Search Bar */}
      <div className={`p-4 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-3`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{ui.backToHome}</span>
          </button>

          <span className="text-xs font-['Outfit'] tracking-wide text-rose-700 dark:text-rose-300 font-bold">
            {ui.picturesBanner}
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
              className={`w-full pl-10 pr-4 py-2.5 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} focus:border-rose-500 text-sm text-slate-900 dark:text-slate-100 focus:outline-none`}
            />
          </div>
          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            className={`px-4 py-2.5 rounded-xl ${modeCfg.accentBg} ${modeCfg.accentBgHover} disabled:opacity-50 text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-all cursor-pointer`}
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
            <span>{modeCfg.actionLabel[targetLanguage] || modeCfg.actionLabel.ja}</span>
          </button>
        </form>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className={`py-16 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} flex flex-col items-center justify-center gap-3 text-center px-6`}>
          <Loader2 className="w-8 h-8 animate-spin text-rose-600 dark:text-rose-400" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {query}
              {ui.picturesLoadingTitle}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {ui.picturesLoadingDesc}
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

      {/* +1 Keyword Tabs & Google-Image-Style Gallery */}
      {result && !isLoading && (
        <div className="space-y-4">
          {/* Tab Strip + Custom +1 Tab Input */}
          <div className={`p-3 sm:p-4 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-3`}>
            <div
              className="flex items-center gap-2 overflow-x-auto pb-1"
              role="tablist"
              aria-label="Picture tabs"
            >
              {result.tabs.map((tab) => {
                const isActive = activeTab?.id === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTabId(tab.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                      isActive
                        ? `${modeCfg.accentBg} text-white shadow-sm`
                        : `${modeCfg.cardMutedSurface} text-slate-700 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-white/10 border ${modeCfg.cardBorder}`
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        isActive ? 'text-rose-100' : 'text-slate-400'
                      }`}
                    >
                      ({tab.images.length})
                    </span>
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleAddTabSubmit}
              className={`flex flex-wrap items-center gap-2 pt-2 border-t ${modeCfg.cardBorder}`}
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 max-w-full truncate">
                {result.query} {ui.picturesAddTabPrefix}
              </span>
              <input
                type="text"
                value={customSuffix}
                onChange={(e) => setCustomSuffix(e.target.value)}
                placeholder={ui.picturesAddTabPlaceholder}
                className={`min-w-[140px] flex-1 sm:max-w-xs px-3 py-1.5 rounded-lg ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-rose-500`}
              />
              <button
                type="submit"
                disabled={!customSuffix.trim() || isAddingTab}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg ${modeCfg.cardMutedSurface} hover:bg-rose-50 dark:hover:bg-white/10 text-slate-800 dark:text-slate-200 border ${modeCfg.cardBorder} text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer`}
              >
                {isAddingTab ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{ui.picturesAddTabBtn}</span>
              </button>
            </form>
          </div>

          {/* Image Grid */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab?.id || 'empty'}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              {!activeTab || activeTab.images.length === 0 ? (
                <div className="py-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {ui.picturesEmpty}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                    {activeTab.images.map((pic) => {
                      const imgSrc = pic.thumbnailUrl || pic.imageUrl;
                      const broken = failedUrls[pic.id];
                      const saved = isSavedInCanvas(pic.id, imgSrc);

                      return (
                        <article
                          key={pic.id}
                          draggable
                          onDragStart={(e) => handleDragStart(e, pic)}
                          className={`group rounded-xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} hover:border-rose-400 dark:hover:border-rose-500 overflow-hidden flex flex-col justify-between transition-all shadow-sm`}
                        >
                          <button
                            type="button"
                            onClick={() => setLightboxPic(pic)}
                            className={`relative w-full aspect-[4/3] ${modeCfg.cardMutedSurface} overflow-hidden cursor-zoom-in block`}
                          >
                            {broken ? (
                              <div className="w-full h-full flex flex-col items-center justify-center p-3 text-slate-400 dark:text-slate-600 gap-1">
                                <ImageIcon className="w-7 h-7" />
                                <span className="text-[11px] line-clamp-2">{pic.title}</span>
                              </div>
                            ) : (
                              <img
                                src={imgSrc}
                                alt={pic.title}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                onError={() =>
                                  setFailedUrls((prev) => ({ ...prev, [pic.id]: true }))
                                }
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                              />
                            )}
                          </button>

                          <div className="p-2.5 space-y-2">
                            <div className="space-y-0.5">
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate" title={pic.sourceTitle || pic.domain}>
                                {pic.sourceTitle && pic.sourceTitle !== pic.domain
                                  ? `${pic.sourceTitle} · ${pic.domain}`
                                  : pic.domain}
                              </div>
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 line-clamp-1" title={pic.title}>
                                {pic.title}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-1.5">
                              <a
                                href={pic.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-rose-600 dark:hover:text-rose-300 truncate"
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate">{ui.canvasSavedSource}</span>
                              </a>

                              <button
                                type="button"
                                onClick={() => onSavePictureToCanvas(pic, activeTab.label)}
                                disabled={saved}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                  saved
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                                    : `${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white`
                                }`}
                              >
                                {saved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                                <span>{saved ? ui.addedToCanvas : ui.addToCanvas}</span>
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {onLoadMorePictures && activeTab.hasMore !== false && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        disabled={isLoadingMore}
                        onClick={async () => {
                          if (!activeTab || isLoadingMore) return;
                          setIsLoadingMore(true);
                          try {
                            await onLoadMorePictures(activeTab.id);
                          } finally {
                            setIsLoadingMore(false);
                          }
                        }}
                        className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} hover:border-rose-400 dark:hover:border-rose-500 text-xs sm:text-sm font-bold text-rose-700 dark:text-rose-300 shadow-sm transition-all disabled:opacity-50 cursor-pointer`}
                      >
                        {isLoadingMore ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Plus className="w-4 h-4" />
                        )}
                        <span>{isLoadingMore ? ui.picturesLoadingMore : ui.picturesLoadMore}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {lightboxPic && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          onClick={() => setLightboxPic(null)}
        >
          <div
            className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {lightboxPic.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                  {lightboxPic.sourceTitle || lightboxPic.domain}
                  {lightboxPic.sourceTitle && lightboxPic.sourceTitle !== lightboxPic.domain
                    ? ` · ${lightboxPic.domain}`
                    : ''}
                  {lightboxPic.license ? ` · ${lightboxPic.license}` : ''}
                </p>
                {lightboxPic.relevanceReason && (
                  <p className="text-[11px] text-rose-700 dark:text-rose-300 truncate mt-0.5">
                    {lightboxPic.relevanceReason}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxPic(null)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-4 overflow-auto">
              <img
                src={lightboxPic.imageUrl || lightboxPic.thumbnailUrl}
                alt={lightboxPic.title}
                referrerPolicy="no-referrer"
                className="max-h-[60vh] max-w-full object-contain rounded-lg"
              />
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
              <a
                href={lightboxPic.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{ui.canvasOpenOrigin}</span>
              </a>

              <button
                type="button"
                onClick={() => onSavePictureToCanvas(lightboxPic, activeTab?.label || result?.query || '')}
                disabled={isSavedInCanvas(lightboxPic.id, lightboxPic.thumbnailUrl || lightboxPic.imageUrl)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                  isSavedInCanvas(lightboxPic.id, lightboxPic.thumbnailUrl || lightboxPic.imageUrl)
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300'
                    : `${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white`
                }`}
              >
                {isSavedInCanvas(lightboxPic.id, lightboxPic.thumbnailUrl || lightboxPic.imageUrl) ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{ui.addedToCanvas}</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>{ui.addToCanvas}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
