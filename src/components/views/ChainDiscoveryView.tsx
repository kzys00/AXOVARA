import React, { useEffect, useRef, useState } from 'react';
import {
  ChainNode,
  ChainRelationType,
  SearchResultCard,
  SupportedLanguageCode,
} from '../../types/search';
import { discoverChainNodes } from '../../utils/geminiClient';
import { APP_MODE_CONFIG } from '../../utils/modeConfig';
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

const CHAIN_UI: Record<
  SupportedLanguageCode,
  {
    headerTitle: string;
    headerHint: string;
    trailLabel: string;
    trailRoot: string;
    trailLevelPrefix: string;
    semanticMatchTitle: string;
    retry: string;
    stepPrefix: string;
    stepSuffix: string;
    similarityLabel: string;
    reasonLabel: string;
    digHere: string;
    summaryBtn: string;
    addedBtn: string;
    canvasBtn: string;
    loadingMsg: string;
    errorMsg: string;
    relations: Record<ChainRelationType, string>;
  }
> = {
  ja: {
    headerTitle: '芋づる式データ探索（連鎖ディスカバリー × 意味類似度ランキング）',
    headerHint: 'カードをクリックして次の関連リンクへ連鎖探索',
    trailLabel: '探索経路:',
    trailRoot: '起点: ',
    trailLevelPrefix: '階層',
    semanticMatchTitle: '意味ベクトル一致（既存検索結果から関連度の高いページ）',
    retry: '再試行',
    stepPrefix: '第 ',
    stepSuffix: ' 連鎖ステップ',
    similarityLabel: '関連度',
    reasonLabel: '繋がり:',
    digHere: 'ここから掘る',
    summaryBtn: '根拠要約',
    addedBtn: '追加済',
    canvasBtn: 'キャンバス',
    loadingMsg: 'Web検索と意味ベクトル（gemini-embedding-2）で関連知識を芋づる式に取得中...',
    errorMsg: '芋づる式探索の実行中にエラーが発生しました。',
    relations: {
      deep_dive: '深掘り・詳細',
      prerequisite: '前提・背景',
      application: '応用・派生',
      counterpoint: '代替・課題',
    },
  },
  en: {
    headerTitle: 'Chain Discovery (Semantic Similarity Exploration)',
    headerHint: 'Click any card to follow connected concepts',
    trailLabel: 'Path:',
    trailRoot: 'Origin: ',
    trailLevelPrefix: 'Step ',
    semanticMatchTitle: 'Semantic Vector Matches from Existing Results',
    retry: 'Retry',
    stepPrefix: 'Chain Step ',
    stepSuffix: '',
    similarityLabel: 'Relevance',
    reasonLabel: 'Connection:',
    digHere: 'Explore Next',
    summaryBtn: 'Summary',
    addedBtn: 'Saved',
    canvasBtn: 'Canvas',
    loadingMsg: 'Discovering connected references via web search & semantic embeddings...',
    errorMsg: 'Failed to run chain discovery.',
    relations: {
      deep_dive: 'Deep Dive',
      prerequisite: 'Background',
      application: 'Application',
      counterpoint: 'Counterpoint',
    },
  },
  zh: {
    headerTitle: '顺藤摸瓜知识探索（语义关联链路）',
    headerHint: '点击任意卡片继续沿关联线索深入探索',
    trailLabel: '探索路径:',
    trailRoot: '起点: ',
    trailLevelPrefix: '第 ',
    semanticMatchTitle: '语义向量匹配（高相关已有页面）',
    retry: '重试',
    stepPrefix: '第 ',
    stepSuffix: ' 步关联结果',
    similarityLabel: '相关度',
    reasonLabel: '关联:',
    digHere: '继续深挖',
    summaryBtn: '循证摘要',
    addedBtn: '已保存',
    canvasBtn: '画布',
    loadingMsg: '正在通过网页搜索与语义向量收集关联线索...',
    errorMsg: '链式探索执行失败。',
    relations: {
      deep_dive: '深入细节',
      prerequisite: '前置背景',
      application: '应用延伸',
      counterpoint: '替代与局限',
    },
  },
  ko: {
    headerTitle: '연쇄 지식 탐색 (의미 유사도 기반 연결)',
    headerHint: '카드를 눌러 연결된 다음 자료로 이어서 탐색하세요',
    trailLabel: '탐색 경로:',
    trailRoot: '시작: ',
    trailLevelPrefix: '단계 ',
    semanticMatchTitle: '의미 벡터 일치 페이지',
    retry: '다시 시도',
    stepPrefix: '연쇄 단계 ',
    stepSuffix: '',
    similarityLabel: '관련도',
    reasonLabel: '연결 근거:',
    digHere: '여기서 더 파기',
    summaryBtn: '근거 요약',
    addedBtn: '저장됨',
    canvasBtn: '캔버스',
    loadingMsg: '웹 검색과 의미 임베딩으로 연관 자료를 수집 중입니다...',
    errorMsg: '연쇄 탐색 중 오류가 발생했습니다.',
    relations: {
      deep_dive: '심층 상세',
      prerequisite: '배경 지식',
      application: '응용·확장',
      counterpoint: '대안·한계',
    },
  },
  es: {
    headerTitle: 'Exploración en Cadena (Similitud Semántica)',
    headerHint: 'Pulsa cualquier tarjeta para seguir enlaces relacionados',
    trailLabel: 'Ruta:',
    trailRoot: 'Origen: ',
    trailLevelPrefix: 'Nivel ',
    semanticMatchTitle: 'Coincidencias semánticas vectoriales',
    retry: 'Reintentar',
    stepPrefix: 'Paso ',
    stepSuffix: '',
    similarityLabel: 'Relevancia',
    reasonLabel: 'Conexión:',
    digHere: 'Seguir cadena',
    summaryBtn: 'Resumen',
    addedBtn: 'Guardado',
    canvasBtn: 'Lienzo',
    loadingMsg: 'Descubriendo fuentes conectadas mediante búsqueda y vectores semánticos...',
    errorMsg: 'Error al ejecutar la exploración en cadena.',
    relations: {
      deep_dive: 'Profundizar',
      prerequisite: 'Contexto',
      application: 'Aplicación',
      counterpoint: 'Contrapunto',
    },
  },
  fr: {
    headerTitle: 'Exploration en Chaîne (Similarité Sémantique)',
    headerHint: 'Cliquez sur une carte pour explorer les concepts liés',
    trailLabel: 'Parcours :',
    trailRoot: 'Origine : ',
    trailLevelPrefix: 'Niveau ',
    semanticMatchTitle: 'Correspondances vectorielles sémantiques',
    retry: 'Réessayer',
    stepPrefix: 'Étape ',
    stepSuffix: '',
    similarityLabel: 'Pertinence',
    reasonLabel: 'Lien :',
    digHere: 'Creuser ici',
    summaryBtn: 'Résumé',
    addedBtn: 'Enregistré',
    canvasBtn: 'Canevas',
    loadingMsg: 'Exploration des liens sémantiques et sources Web...',
    errorMsg: 'Erreur lors de l’exploration en chaîne.',
    relations: {
      deep_dive: 'Approfondir',
      prerequisite: 'Prérequis',
      application: 'Application',
      counterpoint: 'Contrepoint',
    },
  },
  de: {
    headerTitle: 'Ketten-Entdeckung (Semantische Ähnlichkeit)',
    headerHint: 'Klicken Sie auf eine Karte, um verknüpfte Konzepte zu verfolgen',
    trailLabel: 'Pfad:',
    trailRoot: 'Start: ',
    trailLevelPrefix: 'Stufe ',
    semanticMatchTitle: 'Semantische Vektor-Treffer',
    retry: 'Wiederholen',
    stepPrefix: 'Kettenschritt ',
    stepSuffix: '',
    similarityLabel: 'Relevanz',
    reasonLabel: 'Bezug:',
    digHere: 'Weiter vertiefen',
    summaryBtn: 'Beleg-Kurzfassung',
    addedBtn: 'Gespeichert',
    canvasBtn: 'Canvas',
    loadingMsg: 'Verknüpfte Quellen werden über Websuche & Embeddings ermittelt...',
    errorMsg: 'Fehler bei der Ketten-Suche.',
    relations: {
      deep_dive: 'Vertiefung',
      prerequisite: 'Grundlagen',
      application: 'Anwendung',
      counterpoint: 'Gegenposition',
    },
  },
};

const RELATION_COLOR: Record<ChainRelationType, string> = {
  deep_dive:
    'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800',
  prerequisite:
    'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
  application:
    'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
  counterpoint:
    'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800',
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
  const txt = CHAIN_UI[targetLanguage] || CHAIN_UI.ja;
  const modeCfg = APP_MODE_CONFIG.research;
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
      setError(err?.message || txt.errorMsg);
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
    tags: [txt.relations[node.relationType] || node.relationType, ...node.nextKeywords.slice(0, 2)],
    similarityScore: node.similarityScore,
  });

  const isInCanvas = (id: string) => canvasItems.some((i) => i.id === id);

  return (
    <div className="space-y-4">
      {/* Header & Breadcrumb Trail */}
      <div className={`p-4 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-3`}>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {txt.headerTitle}
            </h3>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {txt.headerHint}
          </span>
        </div>

        {/* Trail Breadcrumb */}
        {chainTrail.length > 0 && (
          <div className={`flex items-center flex-wrap gap-1.5 text-xs pt-1 border-t ${modeCfg.cardBorder}`}>
            <span className="text-slate-500 dark:text-slate-400 font-medium mr-1">
              {txt.trailLabel}
            </span>
            {chainTrail.map((step, i) => (
              <React.Fragment key={i}>
                {i > 0 && <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                <span className={`px-2.5 py-1 rounded-lg ${modeCfg.softBadgeBg} border ${modeCfg.softBadgeBorder} text-slate-800 dark:text-slate-200 font-semibold max-w-[240px] truncate`}>
                  {i === 0 ? txt.trailRoot : `${txt.trailLevelPrefix}${i}: `}
                  {step.label}
                </span>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      {/* Semantic Matches from current search via gemini-embedding-2 */}
      {matchedCards.length > 0 && (
        <div className={`p-3.5 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} space-y-2`}>
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>{txt.semanticMatchTitle}</span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {matchedCards.map((mc) => (
              <a
                key={mc.id}
                href={mc.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg ${modeCfg.cardSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-xs transition-colors`}
              >
                <span className={`font-mono font-bold ${modeCfg.accentText} tabular-nums`}>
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white text-xs font-semibold shrink-0`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{txt.retry}</span>
            </button>
          )}
        </div>
      )}

      {/* Multi-level Chain Levels */}
      <div className="space-y-6">
        {nodesByLevel.map((levelNodes, levelIdx) => (
          <div key={levelIdx} className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
              <Compass className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>
                {txt.stepPrefix}
                {levelIdx + 1}
                {txt.stepSuffix} ({levelNodes.length})
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {levelNodes.map((node) => {
                const relLabel = txt.relations[node.relationType] || txt.relations.deep_dive;
                const relColor = RELATION_COLOR[node.relationType] || RELATION_COLOR.deep_dive;
                const cardForm = nodeToCard(node);
                const added = isInCanvas(node.id);

                return (
                  <article
                    key={node.id}
                    className={`p-4 rounded-xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} transition-all flex flex-col justify-between gap-3`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className={`px-2 py-0.5 rounded font-semibold border ${relColor}`}>
                          {relLabel}
                        </span>
                        <span className="font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                          {txt.similarityLabel} {node.similarityScore}% · {node.domain}
                        </span>
                      </div>

                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                        <a
                          href={node.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline inline-flex items-center gap-1.5"
                        >
                          <span>{node.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-60" />
                        </a>
                      </h4>

                      <p className={`text-xs ${modeCfg.accentText} ${modeCfg.softBadgeBg} px-2.5 py-1.5 rounded-lg`}>
                        {txt.reasonLabel} {node.relationReason}
                      </p>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {node.snippet}
                      </p>
                    </div>

                    <div className={`pt-2.5 border-t ${modeCfg.cardBorder} flex items-center justify-between flex-wrap gap-2`}>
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
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg ${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white text-xs font-semibold transition-colors disabled:opacity-50`}
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          <span>{txt.digHere}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSummarizeCard(cardForm)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors`}
                        >
                          <BookOpenCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>{txt.summaryBtn}</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onAddToCanvas(cardForm)}
                        disabled={added}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border ${modeCfg.cardBorder} text-slate-700 dark:text-slate-200 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 disabled:opacity-60`}
                      >
                        {added ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Plus className="w-3.5 h-3.5" />}
                        <span>{added ? txt.addedBtn : txt.canvasBtn}</span>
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
        <div className={`py-10 flex flex-col items-center justify-center gap-2.5 text-slate-600 dark:text-slate-300 ${modeCfg.cardSurface} rounded-2xl border ${modeCfg.cardBorder}`}>
          <Loader2 className="w-7 h-7 animate-spin text-indigo-600 dark:text-indigo-400" />
          <p className="text-xs font-medium">
            {txt.loadingMsg}
          </p>
        </div>
      )}
    </div>
  );
};
