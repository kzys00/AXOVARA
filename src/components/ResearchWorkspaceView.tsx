import React, { useEffect, useRef, useState } from 'react';
import {
  CanvasItem,
  ReportSection,
  ResearchAppendResponse,
  ResearchReport,
  SearchResultCard,
  SupportedLanguageCode,
  ViewType,
  WordEntry,
  WorkspaceExportTarget,
} from '../types/search';
import { ChainDiscoveryView } from './views/ChainDiscoveryView';
import { WordEntryCard } from './WordEntryCard';
import { ResearchAiConsultPanel } from './ResearchAiConsultPanel';
import { lookupWords } from '../utils/geminiClient';
import {
  buildResearchReportMarkdown,
  getExpertiseLevelLabel,
  stripCitationsFromReportText,
} from '../utils/researchHelpers';
import {
  downloadMarkdownFile,
  downloadPdfFromDocument,
} from '../utils/exportUtils';
import { getUiText } from '../utils/i18n';
import { APP_MODE_CONFIG } from '../utils/modeConfig';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  HelpCircle,
  Image as ImageIcon,
  Link2,
  ListTodo,
  Loader2,
  Mail,
  MapPin,
  Plus,
  Quote,
  Search,
  StickyNote,
  X,
} from 'lucide-react';

interface ResearchWorkspaceViewProps {
  report: ResearchReport;
  currentView: ViewType;
  onViewChange: (v: ViewType) => void;
  targetLanguage: SupportedLanguageCode;
  canvasItems: CanvasItem[];
  onSaveReportToCanvas: (report: ResearchReport) => void;
  onAddToCanvas: (card: SearchResultCard) => void;
  onSummarizeCard: (card: SearchResultCard) => void;
  onAppendSectionToReport: (section: ReportSection) => void;
  onAppendResearchPackage: (pkg: ResearchAppendResponse) => void;
  onRunFreshResearch?: (topic: string) => void;
  onBackToHome: () => void;
  onOpenWorkspaceSave?: (target: WorkspaceExportTarget) => void;
}

const WORKSPACE_LOCAL: Record<
  SupportedLanguageCode,
  {
    locale: string;
    consultTabLabel: string;
    consultJumpBtn: string;
    attachedRefLabel: string;
    pdfSummaryHeading: string;
    pdfGlossaryHeading: string;
    wordFetchError: string;
    loadingWordPrefix: string;
    loadingWordSuffix: string;
    citationsCountSuffix: string;
    trustLabel: string;
    mapsPlacesLabel: string;
    excerptPrefix: string;
    diagramGather: string;
    diagramOrganize: string;
    diagramProcessSub: string;
    diagramSummarySub: string;
    diagramVisual: string;
    categories: Record<string, string>;
  }
> = {
  ja: {
    locale: 'ja-JP',
    consultTabLabel: 'AI相談・追加調査',
    consultJumpBtn: 'AI相談で続きを追加',
    attachedRefLabel: '参照資料',
    pdfSummaryHeading: '要約',
    pdfGlossaryHeading: '用語の説明',
    wordFetchError: '用語の WORDS 取得に失敗しました。',
    loadingWordPrefix: '「',
    loadingWordSuffix: '」の発音記号・意味・例文・引用源を WORDS から取得中...',
    citationsCountSuffix: '件',
    trustLabel: '信頼評価',
    mapsPlacesLabel: 'Google Maps 参照スポット・位置情報リンク',
    excerptPrefix: '抜粋:',
    diagramGather: '一次情報収集',
    diagramOrganize: '構造化・統合',
    diagramProcessSub: 'ステップ解析',
    diagramSummarySub: '要点整理',
    diagramVisual: 'わかりやすい図解',
    categories: {
      official: '公式サイト・仕様',
      paper: '学術論文',
      benchmark: '解説・比較記事',
      community: '技術コミュニティ',
      maps: 'Google Maps 地点情報',
    },
  },
  en: {
    locale: 'en-US',
    consultTabLabel: 'AI Consult & Add',
    consultJumpBtn: 'Ask AI & Append More',
    attachedRefLabel: 'Reference File',
    pdfSummaryHeading: 'Executive Summary',
    pdfGlossaryHeading: 'Glossary',
    wordFetchError: 'Failed to load WORDS entry.',
    loadingWordPrefix: 'Loading phonetics, examples & citations for "',
    loadingWordSuffix: '"...',
    citationsCountSuffix: '',
    trustLabel: 'Authority',
    mapsPlacesLabel: 'Google Maps Locations & Places',
    excerptPrefix: 'Excerpt:',
    diagramGather: 'Primary Sources',
    diagramOrganize: 'Synthesis',
    diagramProcessSub: 'Step Analysis',
    diagramSummarySub: 'Key Points',
    diagramVisual: 'Clear Diagram',
    categories: {
      official: 'Official Docs',
      paper: 'Academic Paper',
      benchmark: 'Guide / Analysis',
      community: 'Tech Community',
      maps: 'Google Maps Place',
    },
  },
  zh: {
    locale: 'zh-CN',
    consultTabLabel: 'AI 咨询与追问',
    consultJumpBtn: 'AI 咨询并补充报告',
    attachedRefLabel: '参考资料',
    pdfSummaryHeading: '内容摘要',
    pdfGlossaryHeading: '术语解释',
    wordFetchError: '获取 WORDS 词条失败。',
    loadingWordPrefix: '正在从 WORDS 获取“',
    loadingWordSuffix: '”的音标、释义、例句与引用...',
    citationsCountSuffix: '条',
    trustLabel: '可信度',
    mapsPlacesLabel: 'Google Maps 相关地点链接',
    excerptPrefix: '摘录:',
    diagramGather: '收集一手资料',
    diagramOrganize: '结构化整合',
    diagramProcessSub: '步骤解析',
    diagramSummarySub: '要点梳理',
    diagramVisual: '直观图解',
    categories: {
      official: '官方网站与规范',
      paper: '学术论文',
      benchmark: '评测与对比文章',
      community: '技术社区',
      maps: 'Google Maps 地点',
    },
  },
  ko: {
    locale: 'ko-KR',
    consultTabLabel: 'AI 상담·추가조사',
    consultJumpBtn: 'AI 상담으로 내용 추가',
    attachedRefLabel: '참고 자료',
    pdfSummaryHeading: '요약',
    pdfGlossaryHeading: '용어 설명',
    wordFetchError: 'WORDS 데이터를 불러오지 못했습니다.',
    loadingWordPrefix: '"',
    loadingWordSuffix: '"의 발음기호·의미·예문·출처를 불러오는 중...',
    citationsCountSuffix: '건',
    trustLabel: '신뢰도',
    mapsPlacesLabel: 'Google Maps 장소 및 위치 링크',
    excerptPrefix: '발췌:',
    diagramGather: '1차 자료 수집',
    diagramOrganize: '구조화·통합',
    diagramProcessSub: '단계별 분석',
    diagramSummarySub: '핵심 정리',
    diagramVisual: '명확한 도식',
    categories: {
      official: '공식 사이트·문서',
      paper: '학술 논문',
      benchmark: '해설·비교 기사',
      community: '기술 커뮤니티',
      maps: 'Google Maps 위치 정보',
    },
  },
  es: {
    locale: 'es-ES',
    consultTabLabel: 'Consulta IA y Anexos',
    consultJumpBtn: 'Consultar IA y añadir',
    attachedRefLabel: 'Archivo adjunto',
    pdfSummaryHeading: 'Resumen ejecutivo',
    pdfGlossaryHeading: 'Glosario',
    wordFetchError: 'Error al consultar WORDS.',
    loadingWordPrefix: 'Cargando fonética, ejemplos y citas para "',
    loadingWordSuffix: '"...',
    citationsCountSuffix: '',
    trustLabel: 'Fiabilidad',
    mapsPlacesLabel: 'Lugares en Google Maps',
    excerptPrefix: 'Extracto:',
    diagramGather: 'Fuentes primarias',
    diagramOrganize: 'Síntesis',
    diagramProcessSub: 'Análisis por pasos',
    diagramSummarySub: 'Puntos clave',
    diagramVisual: 'Diagrama claro',
    categories: {
      official: 'Sitio oficial',
      paper: 'Artículo académico',
      benchmark: 'Análisis / Guía',
      community: 'Comunidad técnica',
      maps: 'Google Maps',
    },
  },
  fr: {
    locale: 'fr-FR',
    consultTabLabel: 'Conseil IA & Ajout',
    consultJumpBtn: 'Consulter l’IA et enrichir',
    attachedRefLabel: 'Document joint',
    pdfSummaryHeading: 'Synthèse',
    pdfGlossaryHeading: 'Glossaire',
    wordFetchError: 'Échec de chargement WORDS.',
    loadingWordPrefix: 'Chargement phonétique et citations pour « ',
    loadingWordSuffix: ' »...',
    citationsCountSuffix: '',
    trustLabel: 'Fiabilité',
    mapsPlacesLabel: 'Lieux Google Maps',
    excerptPrefix: 'Extrait :',
    diagramGather: 'Sources primaires',
    diagramOrganize: 'Synthèse',
    diagramProcessSub: 'Analyse étape par étape',
    diagramSummarySub: 'Points clés',
    diagramVisual: 'Schéma clair',
    categories: {
      official: 'Documentation officielle',
      paper: 'Article scientifique',
      benchmark: 'Analyse / Guide',
      community: 'Communauté tech',
      maps: 'Lieu Google Maps',
    },
  },
  de: {
    locale: 'de-DE',
    consultTabLabel: 'KI-Beratung & Ergänzen',
    consultJumpBtn: 'KI fragen & ergänzen',
    attachedRefLabel: 'Referenzdatei',
    pdfSummaryHeading: 'Zusammenfassung',
    pdfGlossaryHeading: 'Glossar',
    wordFetchError: 'WORDS-Abfrage fehlgeschlagen.',
    loadingWordPrefix: 'Lautschrift & Quellen werden geladen für „',
    loadingWordSuffix: '“...',
    citationsCountSuffix: '',
    trustLabel: 'Vertrauen',
    mapsPlacesLabel: 'Google Maps Orte',
    excerptPrefix: 'Auszug:',
    diagramGather: 'Primärquellen',
    diagramOrganize: 'Synthese',
    diagramProcessSub: 'Schrittanalyse',
    diagramSummarySub: 'Kernpunkte',
    diagramVisual: 'Klares Schema',
    categories: {
      official: 'Offizielle Quelle',
      paper: 'Fachartikel',
      benchmark: 'Vergleich / Leitfaden',
      community: 'Tech-Community',
      maps: 'Google Maps Ort',
    },
  },
};

const FallbackDiagramVisual: React.FC<{
  caption: string;
  diagramType?: 'architecture' | 'cycle' | 'comparison' | 'process';
  labels: {
    gather: string;
    organize: string;
    sub: string;
    visual: string;
  };
}> = ({ caption, diagramType = 'architecture', labels }) => {
  return (
    <div className="w-full h-44 bg-[#f6f8ff] dark:bg-[#080d1f] border-b border-indigo-200/70 dark:border-indigo-900/60 flex flex-col items-center justify-center p-4">
      <svg
        viewBox="0 0 360 120"
        className="w-full max-w-[320px] h-28 text-indigo-600 dark:text-indigo-400"
        aria-label={caption}
      >
        <rect
          x="14"
          y="38"
          width="88"
          height="44"
          rx="8"
          className="fill-white dark:fill-[#0d142b] stroke-indigo-300/80 dark:stroke-indigo-800"
          strokeWidth="1.5"
        />
        <rect
          x="136"
          y="22"
          width="88"
          height="76"
          rx="10"
          className="fill-indigo-50 dark:fill-indigo-950/60 stroke-indigo-500"
          strokeWidth="1.75"
        />
        <rect
          x="258"
          y="38"
          width="88"
          height="44"
          rx="8"
          className="fill-white dark:fill-[#0d142b] stroke-indigo-300/80 dark:stroke-indigo-800"
          strokeWidth="1.5"
        />
        <path
          d="M102 60 L132 60 M224 60 L254 60"
          className="stroke-indigo-500"
          strokeWidth="2"
          strokeDasharray={diagramType === 'cycle' ? '4 3' : undefined}
        />
        <text
          x="58"
          y="64"
          textAnchor="middle"
          className="fill-slate-700 dark:fill-slate-300 text-[10px] font-semibold"
        >
          {labels.gather}
        </text>
        <text
          x="180"
          y="56"
          textAnchor="middle"
          className="fill-indigo-800 dark:fill-indigo-200 text-[11px] font-bold"
        >
          {labels.organize}
        </text>
        <text
          x="180"
          y="74"
          textAnchor="middle"
          className="fill-slate-500 dark:fill-slate-400 text-[9px]"
        >
          {labels.sub}
        </text>
        <text
          x="302"
          y="64"
          textAnchor="middle"
          className="fill-slate-700 dark:fill-slate-300 text-[10px] font-semibold"
        >
          {labels.visual}
        </text>
      </svg>
    </div>
  );
};

export const ResearchWorkspaceView: React.FC<ResearchWorkspaceViewProps> = ({
  report,
  currentView,
  onViewChange,
  targetLanguage,
  canvasItems,
  onSaveReportToCanvas,
  onAddToCanvas,
  onSummarizeCard,
  onAppendSectionToReport,
  onAppendResearchPackage,
  onRunFreshResearch,
  onBackToHome,
  onOpenWorkspaceSave,
}) => {
  const ui = getUiText(targetLanguage);
  const wsTxt = WORKSPACE_LOCAL[targetLanguage] || WORKSPACE_LOCAL.ja;
  const modeCfg = APP_MODE_CONFIG.research;
  const workspaceRef = useRef<HTMLElement | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Text selection popover -> open [PICTURES] or [WORDS] in a new tab
  const [selectionBar, setSelectionBar] = useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);

  // Glossary [WORDS] integration state
  const [expandedGlossaryTerm, setExpandedGlossaryTerm] = useState<string | null>(
    report.glossary[0]?.term || null
  );
  const [glossaryWordsCache, setGlossaryWordsCache] = useState<Record<string, WordEntry[]>>({});
  const [loadingGlossaryTerm, setLoadingGlossaryTerm] = useState<string | null>(null);
  const [glossaryErrors, setGlossaryErrors] = useState<Record<string, string>>({});
  const [customWordQuery, setCustomWordQuery] = useState('');
  const [customWordEntries, setCustomWordEntries] = useState<WordEntry[] | null>(null);
  const [loadingCustomWord, setLoadingCustomWord] = useState(false);

  const isReportSaved = canvasItems.some((item) => item.id === report.id);

  // Load [WORDS] details for a glossary term on demand (cached per term + language)
  const fetchGlossaryWordEntry = async (term: string) => {
    const cacheKey = `${targetLanguage}:${term}`;
    if (glossaryWordsCache[cacheKey]) return;
    setLoadingGlossaryTerm(term);
    setGlossaryErrors((prev) => {
      const next = { ...prev };
      delete next[term];
      return next;
    });
    try {
      const res = await lookupWords(term, targetLanguage);
      setGlossaryWordsCache((prev) => ({
        ...prev,
        [cacheKey]: res.entries || [],
      }));
    } catch (err: any) {
      setGlossaryErrors((prev) => ({
        ...prev,
        [term]: err?.message || wsTxt.wordFetchError,
      }));
    } finally {
      setLoadingGlossaryTerm((curr) => (curr === term ? null : curr));
    }
  };

  // Auto-load the first glossary term with [WORDS] when report changes
  useEffect(() => {
    const firstTerm = report.glossary[0]?.term || null;
    setExpandedGlossaryTerm(firstTerm);
    setCustomWordEntries(null);
    if (firstTerm) {
      fetchGlossaryWordEntry(firstTerm);
    }
  }, [report.id, targetLanguage]);

  const handleToggleGlossaryTerm = (term: string) => {
    if (expandedGlossaryTerm === term) {
      setExpandedGlossaryTerm(null);
      return;
    }
    setExpandedGlossaryTerm(term);
    fetchGlossaryWordEntry(term);
  };

  const handleLookupCustomGlossaryWord = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = customWordQuery.trim();
    if (!q || loadingCustomWord) return;
    setLoadingCustomWord(true);
    try {
      const res = await lookupWords(q, targetLanguage);
      setCustomWordEntries(res.entries || []);
    } catch {
      setCustomWordEntries([]);
    } finally {
      setLoadingCustomWord(false);
    }
  };

  // Floating selection toolbar for [RESEARCH] text -> new tab [PICTURES] / [WORDS]
  useEffect(() => {
    const updateSelectionFromViewport = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelectionBar(null);
        return;
      }
      const rawText = sel.toString().replace(/\s+/g, ' ').trim();
      if (!rawText || rawText.length > 90) {
        setSelectionBar(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const containerNode = range.commonAncestorContainer;
      if (!workspaceRef.current || !workspaceRef.current.contains(containerNode)) {
        setSelectionBar(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        setSelectionBar(null);
        return;
      }
      const clampedLeft = Math.min(
        Math.max(rect.left + rect.width / 2, 165),
        window.innerWidth - 165
      );
      const topPos = rect.top > 76 ? rect.top - 10 : rect.bottom + 48;
      setSelectionBar({
        text: rawText,
        top: topPos,
        left: clampedLeft,
      });
    };

    const handleMouseUp = () => {
      setTimeout(updateSelectionFromViewport, 10);
    };
    const handleScrollOrResize = () => {
      setSelectionBar(null);
    };

    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('keyup', handleMouseUp);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('keyup', handleMouseUp);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, []);

  const tabs: { id: ViewType; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'report', label: ui.reportTab, icon: <BookOpen className="w-4 h-4" /> },
    {
      id: 'citations',
      label: ui.citationsTab,
      icon: <Link2 className="w-4 h-4" />,
      count: report.citations.length,
    },
    {
      id: 'chain',
      label: ui.chainView,
      icon: <GitBranch className="w-4 h-4" />,
      count: report.chainNodes.length,
    },
    {
      id: 'consult',
      label: wsTxt.consultTabLabel,
      icon: <Bot className="w-4 h-4" />,
    },
  ];

  const localizedLevel =
    report.expertiseLevel === 'beginner'
      ? ui.levelBeginner
      : report.expertiseLevel === 'expert'
      ? ui.levelExpert
      : ui.levelIntermediate;

  const handleDownloadMd = () => {
    const md = buildResearchReportMarkdown(report);
    downloadMarkdownFile(`Axovara_${report.query.slice(0, 24)}_${Date.now()}.md`, md);
  };

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    try {
      const pdfSections = [
        {
          heading: wsTxt.pdfSummaryHeading,
          body: stripCitationsFromReportText(report.executiveSummary),
        },
        ...report.sections.map((sec) => ({
          heading: stripCitationsFromReportText(sec.heading),
          body: `${stripCitationsFromReportText(sec.body)}${
            sec.keyTakeaway
              ? `\n\n${ui.keyTakeawayLabel} ${stripCitationsFromReportText(sec.keyTakeaway)}`
              : ''
          }`,
        })),
      ];
      if (report.glossary.length > 0) {
        pdfSections.push({
          heading: wsTxt.pdfGlossaryHeading,
          body: report.glossary.map((g) => `・${g.term}: ${g.explanation}`).join('\n'),
        });
      }
      await downloadPdfFromDocument({
        title: stripCitationsFromReportText(report.title),
        subtitle: `${ui.expertiseLabel}: ${localizedLevel || getExpertiseLevelLabel(report.expertiseLevel)} / ${report.query}`,
        sections: pdfSections,
        footer: `Axovara Report · ${new Date(report.createdAt).toLocaleDateString(wsTxt.locale)}`,
        filename: `Axovara_${report.query.slice(0, 24)}_${Date.now()}.pdf`,
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const chainSeedCards: SearchResultCard[] = report.citations.map((cit) => ({
    id: cit.id,
    title: cit.title,
    originalTitle: cit.title,
    source: cit.domain,
    sourceType: cit.sourceCategory === 'paper' ? 'paper' : 'official',
    url: cit.url,
    lens: ['all', 'expert'],
    credibilityScore: cit.authorityScore,
    year: '2026',
    snippet: cit.excerpt,
    keyPoints: [cit.excerpt],
    tags: [report.query],
  }));

  return (
    <section ref={workspaceRef} className="space-y-4 relative">
      {/* Floating Selection Toolbar: Open selected text in PICTURES or WORDS new tab */}
      {selectionBar && (
        <div
          role="toolbar"
          aria-label="選択テキストを別タブで調査"
          onMouseDown={(e) => e.preventDefault()}
          style={{
            top: `${selectionBar.top}px`,
            left: `${selectionBar.left}px`,
            transform: 'translate(-50%, -100%)',
          }}
          className="fixed z-50 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 dark:bg-[#0d142b] text-white border border-indigo-700/70 shadow-2xl text-xs whitespace-nowrap"
        >
          <span className="max-w-[130px] truncate text-slate-300 font-medium px-1">
            「{selectionBar.text}」
          </span>
          <a
            href={`/?mode=pictures&q=${encodeURIComponent(selectionBar.text)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSelectionBar(null)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white font-bold font-['Outfit'] tracking-wide transition-colors"
            title="選択中の言葉で PICTURES を別タブで開く"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>PICTURES</span>
            <ExternalLink className="w-3 h-3 opacity-80" />
          </a>
          <a
            href={`/?mode=words&q=${encodeURIComponent(selectionBar.text)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSelectionBar(null)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white font-bold font-['Outfit'] tracking-wide transition-colors"
            title="選択中の言葉で WORDS を別タブで開く"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>WORDS</span>
            <ExternalLink className="w-3 h-3 opacity-80" />
          </a>
          <button
            type="button"
            onClick={() => setSelectionBar(null)}
            aria-label="ツールバーを閉じる"
            className="p-1 rounded-md text-slate-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Switcher & Quick Actions */}
      <div className={`p-3 sm:p-4 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-3 shadow-sm`}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="調査結果確認タブ">
            {tabs.map((tab) => {
              const active = currentView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onViewChange(tab.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? `${modeCfg.accentBg} text-white shadow-sm`
                      : `${modeCfg.cardMutedSurface} text-slate-700 dark:text-slate-300 border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder}`
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        active ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      ({tab.count})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{ui.tryAnotherTopic}</span>
          </button>
        </div>

        {/* Save & Download Strip */}
        <div className={`flex items-center justify-between gap-2 flex-wrap pt-2.5 border-t ${modeCfg.cardBorder} text-xs`}>
          <div className="text-slate-500 dark:text-slate-400 flex items-center flex-wrap gap-2">
            <span>
              {ui.expertiseLabel}:{' '}
              <strong className="text-slate-800 dark:text-slate-200">{localizedLevel}</strong>
            </span>
            <span>·</span>
            <span className={modeCfg.accentText}>{ui.selectionTip}</span>
            {report.attachedFileName && (
              <>
                <span>·</span>
                <span>
                  {wsTxt.attachedRefLabel}: {report.attachedFileName}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {currentView !== 'consult' && (
              <button
                type="button"
                onClick={() => onViewChange('consult')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${modeCfg.softBadgeBg} ${modeCfg.accentText} border ${modeCfg.softBadgeBorder} ${modeCfg.accentHoverBorder} text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer`}
              >
                <Bot className="w-3.5 h-3.5" />
                <span>{wsTxt.consultJumpBtn}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onSaveReportToCanvas(report)}
              disabled={isReportSaved}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isReportSaved
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                  : `${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white`
              }`}
            >
              {isReportSaved ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{isReportSaved ? ui.reportSaved : ui.saveReportToCanvas}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadMd}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{ui.saveMarkdown}</span>
            </button>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-indigo-950 dark:hover:bg-indigo-900 border border-transparent dark:border-indigo-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isExportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span>{ui.savePdf}</span>
            </button>

            {onOpenWorkspaceSave && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceSave('gmail')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer`}
                >
                  <Mail className="w-3.5 h-3.5 text-rose-500" />
                  <span>Gmail</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceSave('keep')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer`}
                >
                  <StickyNote className="w-3.5 h-3.5 text-amber-500" />
                  <span>Keep</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceSave('docs')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer`}
                >
                  <FileText className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Docs</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceSave('tasks')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer`}
                >
                  <ListTodo className="w-3.5 h-3.5 text-emerald-500" />
                  <span>ToDo</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* TAB 1: Report (Clean Report prose + Web figures + WORDS Glossary) */}
      {currentView === 'report' && (
        <article className="space-y-6">
          {/* Title & Clean Summary */}
          <div className={`p-6 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-4 shadow-sm`}>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug">
              {stripCitationsFromReportText(report.title)}
            </h1>
            <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed">
              {stripCitationsFromReportText(report.executiveSummary)}
            </p>
          </div>

          {/* Clean Report Sections */}
          <div className={`p-6 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} divide-y divide-indigo-100/80 dark:divide-indigo-900/50 space-y-6 shadow-sm`}>
            {report.sections.map((sec, idx) => (
              <section key={sec.id} className={idx > 0 ? 'pt-6 space-y-2.5' : 'space-y-2.5'}>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  {idx + 1}. {stripCitationsFromReportText(sec.heading)}
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-7 whitespace-pre-line">
                  {stripCitationsFromReportText(sec.body)}
                </p>
                {sec.keyTakeaway && (
                  <p className={`text-xs sm:text-sm ${modeCfg.accentText} ${modeCfg.softBadgeBg} border ${modeCfg.softBadgeBorder} px-3.5 py-2.5 rounded-xl`}>
                    <strong>{ui.keyTakeawayLabel}</strong> {stripCitationsFromReportText(sec.keyTakeaway)}
                  </p>
                )}
              </section>
            ))}
          </div>

          {/* Website Figures with Small Attribution Underneath */}
          {report.figures.length > 0 && (
            <div className={`p-6 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-4 shadow-sm`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {ui.figuresHeading}
                </h2>
                <a
                  href={`/?mode=pictures&q=${encodeURIComponent(report.query)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:underline"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{ui.seeMoreInPictures}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {report.figures.map((fig) => {
                  const useFallback = !fig.imageUrl || failedImages[fig.id];
                  return (
                    <figure
                      key={fig.id}
                      className={`rounded-xl border ${modeCfg.cardBorder} overflow-hidden ${modeCfg.cardMutedSurface} flex flex-col justify-between`}
                    >
                      {useFallback ? (
                        <FallbackDiagramVisual
                          caption={fig.caption}
                          diagramType={fig.fallbackDiagramType}
                          labels={{
                            gather: wsTxt.diagramGather,
                            organize: wsTxt.diagramOrganize,
                            sub:
                              fig.fallbackDiagramType === 'process'
                                ? wsTxt.diagramProcessSub
                                : wsTxt.diagramSummarySub,
                            visual: wsTxt.diagramVisual,
                          }}
                        />
                      ) : (
                        <div className={`w-full h-44 bg-white dark:bg-[#080d1f] flex items-center justify-center overflow-hidden border-b ${modeCfg.cardBorder}`}>
                          <img
                            src={fig.imageUrl}
                            alt={fig.caption}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [fig.id]: true }))
                            }
                            className="w-full h-full object-contain"
                          />
                        </div>
                      )}
                      <figcaption className="p-3 space-y-1">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-snug">
                          {fig.caption}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {ui.sourceLabel}{' '}
                          <a
                            href={fig.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-indigo-600 dark:hover:text-indigo-400 underline"
                          >
                            {fig.sourceTitle}
                          </a>
                        </div>
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bottom Glossary powered by WORDS mechanism */}
          <div className={`p-6 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-4 shadow-sm`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                  <HelpCircle className="w-4 h-4 text-orange-600 dark:text-amber-400" />
                  <span>{ui.glossaryHeading}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {ui.glossaryDesc}
                </p>
              </div>
              <a
                href={`/?mode=words&q=${encodeURIComponent(report.glossary[0]?.term || report.query)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700 dark:text-amber-300 hover:underline"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>{ui.openWordsNewTab}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {/* Quick WORDS lookup bar inside Glossary */}
            <form
              onSubmit={handleLookupCustomGlossaryWord}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={customWordQuery}
                  onChange={(e) => setCustomWordQuery(e.target.value)}
                  placeholder={ui.glossaryLookupPlaceholder}
                  className={`w-full pl-9 pr-3 py-2 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} focus:border-amber-500 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none`}
                />
              </div>
              <button
                type="submit"
                disabled={loadingCustomWord || !customWordQuery.trim()}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {loadingCustomWord ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookOpen className="w-3.5 h-3.5" />}
                <span>{ui.glossaryLookupBtn}</span>
              </button>
            </form>

            {customWordEntries && customWordEntries.length > 0 && (
              <div className="space-y-3 pt-1">
                {customWordEntries.map((entry) => (
                  <WordEntryCard
                    key={entry.id}
                    compact
                    entry={entry}
                    targetLanguage={targetLanguage}
                    canvasItems={canvasItems}
                    onAddToCanvas={onAddToCanvas}
                    onSelectRelatedWord={(rw) => {
                      setCustomWordQuery(rw);
                      setLoadingCustomWord(true);
                      lookupWords(rw, targetLanguage)
                        .then((res) => setCustomWordEntries(res.entries || []))
                        .finally(() => setLoadingCustomWord(false));
                    }}
                  />
                ))}
              </div>
            )}

            {report.glossary.length > 0 && (
              <div className="space-y-3">
                {report.glossary.map((g, idx) => {
                  const isOpen = expandedGlossaryTerm === g.term;
                  const cacheKey = `${targetLanguage}:${g.term}`;
                  const wordEntries = glossaryWordsCache[cacheKey];
                  const isLoadingTerm = loadingGlossaryTerm === g.term;
                  const termErr = glossaryErrors[g.term];

                  return (
                    <div
                      key={`${g.term}-${idx}`}
                      className={`rounded-xl border ${modeCfg.cardBorder} ${modeCfg.cardMutedSurface} overflow-hidden`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleGlossaryTerm(g.term)}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 hover:bg-amber-50/50 dark:hover:bg-amber-950/20 transition-colors cursor-pointer"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-orange-700 dark:text-amber-300">
                            {g.term}
                          </div>
                          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                            {g.explanation}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-orange-700 dark:text-amber-300 shrink-0 mt-0.5">
                          <span>{isOpen ? ui.glossaryCollapse : ui.glossaryExpand}</span>
                          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </div>
                      </button>

                      {isOpen && (
                        <div className={`p-3.5 pt-0 space-y-3 border-t ${modeCfg.cardBorder} bg-white/70 dark:bg-[#080d1f]/60`}>
                          {isLoadingTerm && !wordEntries && (
                            <div className="py-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <Loader2 className="w-4 h-4 animate-spin text-orange-600 dark:text-amber-400" />
                              <span>
                                {wsTxt.loadingWordPrefix}
                                {g.term}
                                {wsTxt.loadingWordSuffix}
                              </span>
                            </div>
                          )}

                          {termErr && (
                            <div className="py-2 text-xs text-rose-600 dark:text-rose-400">
                              {termErr}
                            </div>
                          )}

                          {wordEntries && wordEntries.length > 0 && (
                            <div className="pt-3 space-y-3">
                              {wordEntries.map((entry) => (
                                <WordEntryCard
                                  key={entry.id}
                                  compact
                                  entry={entry}
                                  targetLanguage={targetLanguage}
                                  canvasItems={canvasItems}
                                  onAddToCanvas={onAddToCanvas}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </article>
      )}

      {/* TAB 2: Citations */}
      {currentView === 'citations' && (
        <div className="space-y-4">
          <div className={`p-4 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} flex items-center justify-between flex-wrap gap-2 shadow-sm`}>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {ui.citationsHeading} ({report.citations.length}
                {wsTxt.citationsCountSuffix})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {ui.citationsDesc}
              </p>
            </div>
          </div>

          {report.mapPlaces && report.mapPlaces.length > 0 && (
            <div className={`p-4 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-2.5 shadow-sm`}>
              <div className={`flex items-center gap-2 text-xs font-bold ${modeCfg.accentText}`}>
                <MapPin className="w-4 h-4" />
                <span>{wsTxt.mapsPlacesLabel}</span>
              </div>
              <div className="space-y-2">
                {report.mapPlaces.map((mp, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} text-xs space-y-1`}
                  >
                    <a
                      href={mp.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 inline-flex items-center gap-1.5"
                    >
                      <span>{mp.title}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <div className="font-mono text-[11px] text-slate-500 truncate">{mp.uri}</div>
                    {mp.reviewSnippets && mp.reviewSnippets.length > 0 && (
                      <p className="text-slate-600 dark:text-slate-300">
                        {wsTxt.excerptPrefix} {mp.reviewSnippets.join(' / ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Vertically Stacked Citations List */}
          <div className="space-y-3">
            {report.citations.map((cit, idx) => (
              <article
                key={cit.id}
                className={`p-5 rounded-2xl ${modeCfg.cardSurface} border ${modeCfg.cardBorder} space-y-2.5 shadow-sm`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                      [{idx + 1}]
                    </span>
                    <span className={`font-semibold ${modeCfg.accentText}`}>
                      {wsTxt.categories[cit.sourceCategory] || cit.domain}
                    </span>
                    <span>·</span>
                    <span className="font-mono">{cit.domain}</span>
                    <span>·</span>
                    <span className="tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                      {wsTxt.trustLabel} {cit.authorityScore}%
                    </span>
                  </div>
                </div>

                {/* Site Title & Direct Link */}
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                    <a
                      href={cit.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline inline-flex items-center gap-1.5"
                    >
                      <span>{cit.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    </a>
                  </h3>
                  <a
                    href={cit.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`block text-xs font-mono ${modeCfg.accentText} hover:underline break-all`}
                  >
                    {cit.url}
                  </a>
                </div>

                {/* Verbatim Excerpt */}
                <div className={`p-3.5 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} space-y-1`}>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Quote className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>{ui.citationExcerptLabel}</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {cit.excerpt}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: Chain Discovery */}
      {currentView === 'chain' && (
        <ChainDiscoveryView
          query={report.query}
          seedCard={null}
          existingCards={chainSeedCards}
          targetLanguage={targetLanguage}
          canvasItems={canvasItems}
          onAddToCanvas={onAddToCanvas}
          onSummarizeCard={onSummarizeCard}
        />
      )}

      {/* TAB 4: Embedded AI Consultation & Continuous Search */}
      {currentView === 'consult' && (
        <ResearchAiConsultPanel
          report={report}
          targetLanguage={targetLanguage}
          canvasItems={canvasItems}
          onAppendSectionToReport={onAppendSectionToReport}
          onAppendResearchPackage={onAppendResearchPackage}
          onRunFreshResearch={onRunFreshResearch}
        />
      )}
    </section>
  );
};
