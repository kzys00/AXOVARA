import React, { useEffect, useRef, useState } from 'react';
import {
  ChainNode,
  ChainRelationType,
  SearchResultCard,
  SupportedLanguageCode,
} from '../../types/search';
import { discoverChainNodes } from '../../utils/geminiClient';
import {
  ArrowRight,
  BookOpenCheck,
  Check,
  Compass,
  ExternalLink,
  GitBranch,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';

interface ChainDiscoveryViewProps {
  query: string;
  seedCard: SearchResultCard | null;
  existingCards: SearchResultCard[];
  targetLanguage: SupportedLanguageCode;
  canvasItems: { id: string }[];
  onAddToCanvas: (card: SearchResultCard) => void;
  onSummarizeCard: (card: SearchResultCard) => void;
}

const RELATION_META: Record<
  ChainRelationType,
  { label: string; colorClass: string }
> = {
  deep_dive: {
    label: '深掘り・詳細',
    colorClass: 'text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/50 border-cyan-200 dark:border-cyan-800',
  },
  prerequisite: {
    label: '前提・背景',
    colorClass: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
  },
  application: {
    label: '応用・派生',
    colorClass: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
  },
  counterpoint: {
    label: '代替・課題',
    colorClass: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800',
  },
};

export const ChainDiscoveryView: React.FC<ChainDiscoveryViewProps> = ({
  query,
  seedCard,
  existingCards,
  targetLanguage,
  canvasItems,
  onAddToCanvas,
  onSummarizeCard,
}) => {
  const [chainTrail, setChainTrail] = useState<{ label: string; nodeId: string | null }[]>([]);
  const [nodesByLevel, setNodesByLevel] = useState<ChainNode[][]>([]);
  const [matchedCards, setMatchedCards] = useState<
    { id: string; title: string; url: string; similarityScore: number }[]
  >([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastOptsRef = useRef<{
    label: string;
    seedCard?: SearchResultCard;
    seedQuery?: string;
    parentId?: string | null;
    levelIndex: number;
  } | null>(null);

  const runDiscovery = async (opts: {
    label: string;
    seedCard?: SearchResultCard;
    seedQuery?: string;
    parentId?: string | null;
    levelIndex: number;
  }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    lastOptsRef.current = opts;

    setLoading(true);
    setError(null);
    try {
      const res = await discoverChainNodes(
        {
          seedQuery: opts.seedQuery,
          seedCard: opts.seedCard,
          parentId: opts.parentId ?? null,
          depth: opts.levelIndex + 1,
          existingCards,
          targetLanguage,
        },
        controller.signal
      );

      if (controller.signal.aborted) return;
      setChainTrail((prev) => [
        ...prev.slice(0, opts.levelIndex),
        { label: opts.label, nodeId: opts.parentId ?? null },
      ]);
      setNodesByLevel((prev) => [...prev.slice(0, opts.levelIndex), res.nodes]);
      if (opts.levelIndex === 0) {
        setMatchedCards(res.matchedExistingCards || []);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setError(err?.message || '芋づる式探索の実行中にエラーが発生しました。');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (seedCard) {
      runDiscovery({
        label: seedCard.originalTitle || seedCard.title,
        seedCard,
        parentId: seedCard.id,
        levelIndex: 0,
      });
    } else if (query.trim()) {
      runDiscovery({
        label: query.trim(),
        seedQuery: query.trim(),
        parentId: null,
        levelIndex: 0,
      });
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [seedCard?.id, query, targetLanguage]);

  const nodeToCard = (node: ChainNode): SearchResultCard => ({
    id: node.id,
    title: node.title,
    originalTitle: node.title,
    source: node.source,
    sourceType: 'official',
    url: node.url,
    lens: ['all', 'expert'],
    credibilityScore: Math.max(75, node.similarityScore),
    year: '2026',
    snippet: `${node.relationReason}\n${node.snippet}`,
    keyPoints: node.keyPoints,
    tags: [RELATION_META[node.relationType].label, ...node.nextKeywords.slice(0, 2)],
    similarityScore: node.similarityScore,
  });

  const isInCanvas = (id: string) => canvasItems.some((i) => i.id === id);

  return (
    <div className="space-y-4">
      {/* Header & Breadcrumb Trail */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              芋づる式データ探索（連鎖ディスカバリー × 意味類似度ランキング）
            </h3>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            カードをクリックして次の関連リンクへ連鎖探索
          </span>
        </div>

        {/* Trail Breadcrumb */}
        {chainTrail.length > 0 && (
          <div className="flex items-center flex-wrap gap-1.5 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 font-medium mr-1">探索経路:</span>
            {chainTrail.map((step, i) => (
              <React.Fragment key={i}>
                {i > 0 && <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold max-w-[240px] truncate">
                  {i === 0 ? '起点: ' : `階層${i}: `}
                  {step.label}
                </span>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      {/* Semantic Matches from current search via gemini-embedding-2 */}
      {matchedCards.length > 0 && (
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <span>意味ベクトル一致（既存検索結果から関連度の高いページ）</span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {matchedCards.map((mc) => (
              <a
                key={mc.id}
                href={mc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 text-xs transition-colors"
              >
                <span className="font-mono font-bold text-cyan-700 dark:text-cyan-400 tabular-nums">
                  {mc.similarityScore}%
                </span>
                <span className="text-slate-800 dark:text-slate-200 max-w-[220px] truncate">
                  {mc.title}
                </span>
                <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
              </a>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3 flex-wrap">
          <span>{error}</span>
          {lastOptsRef.current && (
            <button
              type="button"
              onClick={() => lastOptsRef.current && runDiscovery(lastOptsRef.current)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>再試行</span>
            </button>
          )}
        </div>
      )}

      {/* Multi-level Chain Levels */}
      <div className="space-y-6">
        {nodesByLevel.map((levelNodes, levelIdx) => (
          <div key={levelIdx} className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
              <Compass className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <span>
                第 {levelIdx + 1} 連鎖ステップ（{levelNodes.length} 件の関連リンク）
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {levelNodes.map((node) => {
                const meta = RELATION_META[node.relationType] || RELATION_META.deep_dive;
                const cardForm = nodeToCard(node);
                const added = isInCanvas(node.id);

                return (
                  <article
                    key={node.id}
                    className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 dark:hover:border-cyan-600 transition-all flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className={`px-2 py-0.5 rounded font-semibold border ${meta.colorClass}`}>
                          {meta.label}
                        </span>
                        <span className="font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                          関連度 {node.similarityScore}% · {node.domain}
                        </span>
                      </div>

                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                        <a
                          href={node.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-cyan-600 dark:hover:text-cyan-400 hover:underline inline-flex items-center gap-1.5"
                        >
                          <span>{node.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-60" />
                        </a>
                      </h4>

                      <p className="text-xs text-cyan-800 dark:text-cyan-300 bg-cyan-50/70 dark:bg-cyan-950/30 px-2.5 py-1.5 rounded-lg">
                        繋がり: {node.relationReason}
                      </p>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {node.snippet}
                      </p>
                    </div>

                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() =>
                            runDiscovery({
                              label: node.title,
                              seedCard: cardForm,
                              parentId: node.id,
                              levelIndex: levelIdx + 1,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          <span>ここから掘る</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSummarizeCard(cardForm)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors"
                        >
                          <BookOpenCheck className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                          <span>根拠要約</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onAddToCanvas(cardForm)}
                        disabled={added}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                      >
                        {added ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Plus className="w-3.5 h-3.5" />}
                        <span>{added ? '追加済' : 'キャンバス'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {loading && (
        <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
          <Loader2 className="w-7 h-7 animate-spin text-cyan-600 dark:text-cyan-400" />
          <p className="text-xs font-medium">
            Web検索と意味ベクトル（gemini-embedding-2）で関連知識を芋づる式に取得中...
          </p>
        </div>
      )}
    </div>
  );
};
