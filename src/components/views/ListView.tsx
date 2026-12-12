import React from 'react';
import {
  CanvasItem,
  SearchResultCard,
  SupportedLanguageCode,
} from '../../types/search';
import {
  BookOpenCheck,
  Check,
  ExternalLink,
  GitBranch,
  Plus,
  Sparkles,
} from 'lucide-react';
import { getUiText } from '../../utils/i18n';
import { extractDomain } from '../../utils/linkUtils';

interface ListViewProps {
  cards: SearchResultCard[];
  canvasItems: CanvasItem[];
  targetLanguage: SupportedLanguageCode;
  onAddToCanvas: (card: SearchResultCard) => void;
  onRemoveFromCanvas: (id: string) => void;
  onSummarizeCard: (card: SearchResultCard) => void;
  onChainExploreCard: (card: SearchResultCard) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  step: '導入手順',
  pro: 'メリット',
  con: 'リスク・課題',
  cost_capex: '初期費用',
  cost_opex: '運用費用',
};

export const ListView: React.FC<ListViewProps> = ({
  cards,
  canvasItems,
  targetLanguage,
  onAddToCanvas,
  onRemoveFromCanvas,
  onSummarizeCard,
  onChainExploreCard,
}) => {
  const ui = getUiText(targetLanguage);
  const isItemInCanvas = (id: string) => canvasItems.some((i) => i.id === id);

  const handleDragStart = (e: React.DragEvent, card: SearchResultCard) => {
    e.dataTransfer.setData('application/json', JSON.stringify(card));
  };

  if (cards.length === 0) {
    return (
      <div className="py-16 text-center border border-dashed border-slate-300 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900/40">
        <Sparkles className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
          条件に一致する結果が見つかりませんでした
        </h4>
        <p className="text-xs text-slate-500 mt-1">
          視点フィルターを「すべて」に戻すか、別の比較軸をお試しください。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {cards.map((card) => {
        const inCanvas = isItemInCanvas(card.id);
        const domain = extractDomain(card.url);
        const categoryText =
          card.stepNumber !== undefined
            ? `STEP ${card.stepNumber}`
            : card.comparisonCategory && CATEGORY_LABELS[card.comparisonCategory]
            ? CATEGORY_LABELS[card.comparisonCategory]
            : null;

        return (
          <article
            key={card.id}
            draggable
            onDragStart={(e) => handleDragStart(e, card)}
            className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-cyan-400 dark:hover:border-cyan-600 transition-colors space-y-2.5"
          >
            {/* Clean Single-Line Metadata Strip (Zero-Pill Discipline) */}
            <div className="flex items-center justify-between gap-3 flex-wrap text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center flex-wrap gap-x-2 gap-y-1 min-w-0">
                <span className="font-semibold text-cyan-700 dark:text-cyan-400 truncate max-w-[220px]">
                  {card.source}
                </span>
                <span>·</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                  {domain}
                </span>
                {card.year && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums">{card.year}</span>
                  </>
                )}
                <span>·</span>
                <span className="tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                  信頼度 {card.credibilityScore}%
                </span>
                {card.titleMatched && (
                  <>
                    <span>·</span>
                    <span className="text-cyan-700 dark:text-cyan-300 font-semibold">
                      題名一致
                    </span>
                  </>
                )}
                {card.queryOccurrences !== undefined && card.queryOccurrences >= 2 && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums">言及 {card.queryOccurrences}回</span>
                  </>
                )}
                {categoryText && (
                  <>
                    <span>·</span>
                    <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                      {categoryText}
                    </span>
                  </>
                )}
                {card.costEstimate && (
                  <>
                    <span>·</span>
                    <span className="font-medium text-emerald-700 dark:text-emerald-300">
                      {card.costEstimate}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Verbatim Page Title & Direct Website Link */}
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                <a
                  href={card.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-cyan-600 dark:hover:text-cyan-400 hover:underline inline-flex items-center gap-1.5"
                >
                  <span>{card.originalTitle || card.title}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </a>
              </h3>
              {card.originalTitle && card.title && card.originalTitle !== card.title && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  翻訳タイトル: {card.title}
                </p>
              )}
              {card.url && card.url !== '#' && (
                <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate mt-0.5">
                  {card.url}
                </p>
              )}
            </div>

            {/* Serendipity Highlight if relevant */}
            {card.serendipityInsight && (
              <div className="px-3 py-2 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 text-xs text-indigo-900 dark:text-indigo-200">
                <strong className="font-semibold">異分野の視点:</strong> {card.serendipityInsight}
              </div>
            )}

            {/* Clear Snippet */}
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {card.snippet}
            </p>

            {/* Key Points */}
            {card.keyPoints && card.keyPoints.length > 0 && (
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 pl-1">
                {card.keyPoints.slice(0, 3).map((kp, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-cyan-600 dark:text-cyan-400 font-bold shrink-0">•</span>
                    <span>{kp}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* Metrics */}
            {card.metrics && card.metrics.length > 0 && (
              <div className="flex items-center flex-wrap gap-3 pt-1 text-xs font-mono">
                {card.metrics.map((m, idx) => (
                  <span key={idx} className="text-slate-600 dark:text-slate-300">
                    {m.label}:{' '}
                    <strong
                      className={
                        m.positive === true
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : m.positive === false
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-cyan-600 dark:text-cyan-400'
                      }
                    >
                      {m.value}
                    </strong>
                  </span>
                ))}
              </div>
            )}

            {/* Clean Action Footer */}
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onSummarizeCard(card)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-50 hover:bg-cyan-100 dark:bg-cyan-950/60 dark:hover:bg-cyan-900 text-cyan-800 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 text-xs font-semibold transition-colors"
                >
                  <BookOpenCheck className="w-3.5 h-3.5" />
                  <span>{ui.summarizeCard}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onChainExploreCard(card)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
                >
                  <GitBranch className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{ui.chainFromCard}</span>
                </button>

                {card.url && card.url !== '#' && (
                  <a
                    href={card.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors"
                  >
                    <span>{ui.openSite}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <button
                type="button"
                onClick={() => (inCanvas ? onRemoveFromCanvas(card.id) : onAddToCanvas(card))}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${
                  inCanvas
                    ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                    : 'bg-white hover:bg-cyan-600 dark:bg-slate-900 dark:hover:bg-cyan-600 text-slate-700 hover:text-white dark:text-slate-200 border-slate-300 dark:border-slate-700'
                }`}
              >
                {inCanvas ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{inCanvas ? ui.addedToCanvas : ui.addToCanvas}</span>
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
};
