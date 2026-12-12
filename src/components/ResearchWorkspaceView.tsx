import React, { useState } from 'react';
import {
  CanvasItem,
  ResearchReport,
  SearchResultCard,
  SupportedLanguageCode,
  ViewType,
} from '../types/search';
import { ChainDiscoveryView } from './views/ChainDiscoveryView';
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
import {
  ArrowLeft,
  BookOpen,
  Check,
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  HelpCircle,
  Link2,
  Loader2,
  MapPin,
  Plus,
  Quote,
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
  onBackToHome: () => void;
}

const SOURCE_CATEGORY_LABEL: Record<string, string> = {
  official: '公式サイト・仕様',
  paper: '学術論文',
  benchmark: '解説・比較記事',
  community: '技術コミュニティ',
  maps: 'Google Maps 地点情報',
};

const FallbackDiagramVisual: React.FC<{
  caption: string;
  diagramType?: 'architecture' | 'cycle' | 'comparison' | 'process';
}> = ({ caption, diagramType = 'architecture' }) => {
  return (
    <div className="w-full h-44 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center p-4">
      <svg
        viewBox="0 0 360 120"
        className="w-full max-w-[320px] h-28 text-cyan-600 dark:text-cyan-400"
        aria-label={caption}
      >
        <rect
          x="14"
          y="38"
          width="88"
          height="44"
          rx="8"
          className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700"
          strokeWidth="1.5"
        />
        <rect
          x="136"
          y="22"
          width="88"
          height="76"
          rx="10"
          className="fill-cyan-50 dark:fill-cyan-950/60 stroke-cyan-500"
          strokeWidth="1.75"
        />
        <rect
          x="258"
          y="38"
          width="88"
          height="44"
          rx="8"
          className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700"
          strokeWidth="1.5"
        />
        <path
          d="M102 60 L132 60 M224 60 L254 60"
          className="stroke-cyan-500"
          strokeWidth="2"
          strokeDasharray={diagramType === 'cycle' ? '4 3' : undefined}
        />
        <text
          x="58"
          y="64"
          textAnchor="middle"
          className="fill-slate-700 dark:fill-slate-300 text-[10px] font-semibold"
        >
          一次情報収集
        </text>
        <text
          x="180"
          y="56"
          textAnchor="middle"
          className="fill-cyan-800 dark:fill-cyan-200 text-[11px] font-bold"
        >
          構造化・統合
        </text>
        <text
          x="180"
          y="74"
          textAnchor="middle"
          className="fill-slate-500 dark:fill-slate-400 text-[9px]"
        >
          {diagramType === 'process' ? 'ステップ解析' : '要点整理'}
        </text>
        <text
          x="302"
          y="64"
          textAnchor="middle"
          className="fill-slate-700 dark:fill-slate-300 text-[10px] font-semibold"
        >
          わかりやすい図解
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
  onBackToHome,
}) => {
  const ui = getUiText(targetLanguage);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const isReportSaved = canvasItems.some((item) => item.id === report.id);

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
  ];

  const handleDownloadMd = () => {
    const md = buildResearchReportMarkdown(report);
    downloadMarkdownFile(`Axovara_${report.query.slice(0, 24)}_${Date.now()}.md`, md);
  };

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    try {
      const pdfSections = [
        {
          heading: '要約',
          body: stripCitationsFromReportText(report.executiveSummary),
        },
        ...report.sections.map((sec) => ({
          heading: stripCitationsFromReportText(sec.heading),
          body: `${stripCitationsFromReportText(sec.body)}${
            sec.keyTakeaway ? `\n\nポイント: ${stripCitationsFromReportText(sec.keyTakeaway)}` : ''
          }`,
        })),
      ];
      if (report.glossary.length > 0) {
        pdfSections.push({
          heading: '専門用語の補足',
          body: report.glossary.map((g) => `・${g.term}: ${g.explanation}`).join('\n'),
        });
      }
      await downloadPdfFromDocument({
        title: stripCitationsFromReportText(report.title),
        subtitle: `対象レベル: ${getExpertiseLevelLabel(report.expertiseLevel)} / 調査テーマ: ${report.query}`,
        sections: pdfSections,
        footer: `Axovara Report · ${new Date(report.createdAt).toLocaleDateString('ja-JP')}`,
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
    <section className="space-y-4">
      {/* Top 3-Tab Switcher & Quick Actions */}
      <div className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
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
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        active ? 'text-cyan-100' : 'text-slate-500 dark:text-slate-400'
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
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-400 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>別のテーマを調べる</span>
          </button>
        </div>

        {/* Save & Download Strip */}
        <div className="flex items-center justify-between gap-2 flex-wrap pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="text-slate-500 dark:text-slate-400 flex items-center flex-wrap gap-2">
            <span>対象レベル: <strong className="text-slate-800 dark:text-slate-200">{getExpertiseLevelLabel(report.expertiseLevel)}</strong></span>
            {report.attachedFileName && (
              <>
                <span>·</span>
                <span>参照資料: {report.attachedFileName}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => onSaveReportToCanvas(report)}
              disabled={isReportSaved}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                isReportSaved
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                  : 'bg-cyan-600 hover:bg-cyan-500 text-white'
              }`}
            >
              {isReportSaved ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{isReportSaved ? 'キャンバスに保存済' : '調査結果をキャンバスに保存'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadMd}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Markdown保存</span>
            </button>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
            >
              {isExportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span>PDF保存</span>
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: 調査結果 (Clean Report prose WITHOUT inline citations + figures with small source caption + glossary) */}
      {currentView === 'report' && (
        <article className="space-y-6">
          {/* Title & Clean Summary */}
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug">
              {stripCitationsFromReportText(report.title)}
            </h1>
            <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed">
              {stripCitationsFromReportText(report.executiveSummary)}
            </p>
          </div>

          {/* Clean Report Sections (Zero inline citation tags) */}
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 space-y-6">
            {report.sections.map((sec, idx) => (
              <section key={sec.id} className={idx > 0 ? 'pt-6 space-y-2.5' : 'space-y-2.5'}>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  {idx + 1}. {stripCitationsFromReportText(sec.heading)}
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-7 whitespace-pre-line">
                  {stripCitationsFromReportText(sec.body)}
                </p>
                {sec.keyTakeaway && (
                  <p className="text-xs sm:text-sm text-cyan-800 dark:text-cyan-300 bg-cyan-50/70 dark:bg-cyan-950/35 px-3.5 py-2.5 rounded-xl">
                    <strong>要点:</strong> {stripCitationsFromReportText(sec.keyTakeaway)}
                  </p>
                )}
              </section>
            ))}
          </div>

          {/* Website Figures with Small Attribution Underneath */}
          {report.figures.length > 0 && (
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                参考サイトの図版・ビジュアル資料
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {report.figures.map((fig) => {
                  const useFallback = !fig.imageUrl || failedImages[fig.id];
                  return (
                    <figure
                      key={fig.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50/50 dark:bg-slate-950/60 flex flex-col justify-between"
                    >
                      {useFallback ? (
                        <FallbackDiagramVisual
                          caption={fig.caption}
                          diagramType={fig.fallbackDiagramType}
                        />
                      ) : (
                        <div className="w-full h-44 bg-white dark:bg-slate-950 flex items-center justify-center overflow-hidden border-b border-slate-200 dark:border-slate-800">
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
                          引用元:{' '}
                          <a
                            href={fig.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-cyan-600 dark:hover:text-cyan-400 underline"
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

          {/* Terminology Glossary */}
          {report.glossary.length > 0 && (
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                <HelpCircle className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span>専門用語のわかりやすい補足</span>
              </div>
              <dl className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.glossary.map((g, idx) => (
                  <div key={idx} className="py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <dt className="text-xs sm:text-sm font-bold text-cyan-800 dark:text-cyan-300">
                      {g.term}
                    </dt>
                    <dd className="sm:col-span-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {g.explanation}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </article>
      )}

      {/* TAB 2: 引用元 (Vertically stacked list with Title, Direct Link, and Verbatim Excerpt) */}
      {currentView === 'citations' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                引用元サイト・書抜一覧（{report.citations.length} 件）
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                公式サイト・学術論文を優先評価し、実際に参考にした本文箇所を抜き出して表示しています
              </p>
            </div>
          </div>

          {report.mapPlaces && report.mapPlaces.length > 0 && (
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-cyan-800 dark:text-cyan-300">
                <MapPin className="w-4 h-4" />
                <span>Google Maps 参照スポット・位置情報リンク</span>
              </div>
              <div className="space-y-2">
                {report.mapPlaces.map((mp, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                  >
                    <a
                      href={mp.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-slate-900 dark:text-slate-100 hover:text-cyan-600 dark:hover:text-cyan-400 inline-flex items-center gap-1.5"
                    >
                      <span>{mp.title}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <div className="font-mono text-[11px] text-slate-500 truncate">{mp.uri}</div>
                    {mp.reviewSnippets && mp.reviewSnippets.length > 0 && (
                      <p className="text-slate-600 dark:text-slate-300">
                        抜粋: {mp.reviewSnippets.join(' / ')}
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
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                      [{idx + 1}]
                    </span>
                    <span className="font-semibold text-cyan-700 dark:text-cyan-400">
                      {SOURCE_CATEGORY_LABEL[cit.sourceCategory] || cit.domain}
                    </span>
                    <span>·</span>
                    <span className="font-mono">{cit.domain}</span>
                    <span>·</span>
                    <span className="tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                      信頼評価 {cit.authorityScore}%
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
                      className="hover:text-cyan-600 dark:hover:text-cyan-400 hover:underline inline-flex items-center gap-1.5"
                    >
                      <span>{cit.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    </a>
                  </h3>
                  <a
                    href={cit.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-xs font-mono text-cyan-700 dark:text-cyan-400 hover:underline break-all"
                  >
                    {cit.url}
                  </a>
                </div>

                {/* Verbatim Excerpt */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Quote className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                    <span>参考にした部分の書抜</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    「{cit.excerpt}」
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: 芋づる式探索 (Chain Discovery) */}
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
    </section>
  );
};
