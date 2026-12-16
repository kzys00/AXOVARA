import React, { useState } from 'react';
import {
  AppMode,
  CanvasItem,
  ResearchReport,
  SearchResultCard,
  SupportedLanguageCode,
  WorkspaceExportTarget,
} from '../types/search';
import {
  buildCanvasMarkdown,
  stripCitationsFromReportText,
} from '../utils/researchHelpers';
import {
  downloadMarkdownFile,
  downloadPdfFromDocument,
} from '../utils/exportUtils';
import { getUiText } from '../utils/i18n';
import { APP_MODE_CONFIG } from '../utils/modeConfig';
import { synthesizeCanvasReport } from '../utils/geminiClient';
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  ListTodo,
  Loader2,
  Mail,
  Pin,
  Sparkles,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';

export type DroppedCanvasPayload = SearchResultCard & {
  imageUrl?: string;
  thumbnailUrl?: string;
  itemType?: CanvasItem['itemType'];
};

interface ActionCanvasProps {
  appMode?: AppMode;
  items: CanvasItem[];
  targetLanguage: SupportedLanguageCode;
  onRemoveItem: (id: string) => void;
  onClearCanvas: () => void;
  onDropCard: (card: DroppedCanvasPayload) => void;
  onOpenSavedReport: (report: ResearchReport) => void;
  isSearchActive?: boolean;
  onOpenWorkspaceSave?: (target: WorkspaceExportTarget) => void;
}

export const ActionCanvas: React.FC<ActionCanvasProps> = ({
  appMode = 'research',
  items,
  targetLanguage,
  onRemoveItem,
  onClearCanvas,
  onDropCard,
  onOpenSavedReport,
  isSearchActive = false,
  onOpenWorkspaceSave,
}) => {
  const ui = getUiText(targetLanguage);
  const modeCfg = APP_MODE_CONFIG[appMode];
  const [isDragOver, setIsDragOver] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [synthesisError, setSynthesisError] = useState<string | null>(null);
  const [synthesizedReport, setSynthesizedReport] = useState<{
    title: string;
    reportMarkdown: string;
  } | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => setIsDragOver(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    try {
      const dataStr = e.dataTransfer.getData('application/json');
      if (dataStr) {
        const card: DroppedCanvasPayload = JSON.parse(dataStr);
        onDropCard(card);
      }
    } catch {}
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopyFeedback(`${label}をコピーしました`);
    setTimeout(() => setCopyFeedback(null), 2400);
  };

  const handleExportCanvasMarkdown = () => {
    const md = buildCanvasMarkdown(items, synthesizedReport?.reportMarkdown);
    downloadMarkdownFile(`Axovara_Canvas_${Date.now()}.md`, md);
  };

  const handleExportCanvasPdf = async () => {
    if (items.length === 0) return;
    setIsExportingPdf(true);
    try {
      const sections = items.map((item, idx) => {
        if (item.savedReport) {
          const bodyParts = [
            stripCitationsFromReportText(item.savedReport.executiveSummary),
            ...item.savedReport.sections.map(
              (s) => `【${s.heading}】\n${stripCitationsFromReportText(s.body)}`
            ),
          ];
          return {
            heading: `${idx + 1}. ${stripCitationsFromReportText(item.title)}`,
            body: bodyParts.join('\n\n'),
          };
        }
        return {
          heading: `${idx + 1}. ${item.title} (${item.source})`,
          body: [
            item.snippet,
            item.imageUrl ? `画像URL: ${item.imageUrl}` : '',
            item.url && item.url !== '#' ? `元ページ: ${item.url}` : '',
            ...item.keyPoints.map((kp) => `・${kp}`),
          ]
            .filter(Boolean)
            .join('\n'),
        };
      });

      await downloadPdfFromDocument({
        title: 'Axovara アクション・キャンバス収集資料',
        subtitle: `保存件数: ${items.length}件`,
        sections,
        footer: `Axovara Action Canvas · ${new Date().toLocaleDateString('ja-JP')}`,
        filename: `Axovara_Canvas_${Date.now()}.pdf`,
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleSynthesizeUnifiedReport = async () => {
    if (items.length === 0 || isSynthesizing) return;
    setIsSynthesizing(true);
    setSynthesisError(null);
    try {
      const res = await synthesizeCanvasReport(items, targetLanguage);
      setSynthesizedReport(res);
    } catch (err: any) {
      setSynthesisError(err?.message || '統合要約レポートの生成に失敗しました。');
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleDownloadSynthesizedMd = () => {
    if (!synthesizedReport) return;
    downloadMarkdownFile(`Axovara_Unified_Summary_${Date.now()}.md`, synthesizedReport.reportMarkdown);
  };

  const handleDownloadSynthesizedPdf = async () => {
    if (!synthesizedReport) return;
    setIsExportingPdf(true);
    try {
      const blocks = synthesizedReport.reportMarkdown.split(/\n##\s+/).filter(Boolean);
      const sections = blocks.map((block, i) => {
        const [firstLine, ...rest] = block.split('\n');
        return {
          heading: firstLine.replace(/^#+\s*/, '').trim() || `セクション ${i + 1}`,
          body: rest.join('\n').trim() || firstLine,
        };
      });
      await downloadPdfFromDocument({
        title: synthesizedReport.title,
        subtitle: `保存アイテム ${items.length} 件に基づく統合要約レポート`,
        sections:
          sections.length > 0
            ? sections
            : [{ heading: '統合要約レポート', body: synthesizedReport.reportMarkdown }],
        footer: `Axovara Unified Synthesis · ${new Date().toLocaleDateString('ja-JP')}`,
        filename: `Axovara_Unified_Summary_${Date.now()}.pdf`,
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <aside
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`rounded-2xl border transition-all duration-300 flex flex-col ${modeCfg.cardSurface} backdrop-blur-md shadow-xl dark:shadow-2xl overflow-hidden ${
        isSearchActive
          ? 'h-[calc(100vh-10rem)] max-h-[calc(100vh-10rem)]'
          : 'h-[calc(100vh-6.75rem)] max-h-[calc(100vh-6.75rem)]'
      } ${
        isDragOver
          ? `${modeCfg.accentBorder} ring-4 ${modeCfg.ringAccent}`
          : modeCfg.cardBorder
      }`}
    >
      {/* Top Bar */}
      <div className={`p-4 border-b ${modeCfg.cardBorder} flex items-center justify-between shrink-0 ${modeCfg.cardMutedSurface}`}>
        <div className="flex items-center gap-2">
          <div className={`p-1.5 rounded-lg border ${modeCfg.canvasIconBox}`}>
            <ClipboardCheck className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 font-['Outfit']">
              <span>{ui.canvasTitle}</span>
              <span className={`text-xs font-mono ${modeCfg.accentText} tabular-nums`}>
                ({items.length})
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {ui.canvasSubtitle}
            </p>
          </div>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearCanvas}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            title={ui.clearAll}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Feedback Banner */}
      {(copyFeedback || synthesisError) && (
        <div
          className={`mx-3 mt-2 p-2 rounded-lg text-xs flex items-center gap-2 border ${
            synthesisError
              ? 'bg-rose-50 dark:bg-rose-950 border-rose-300 text-rose-800 dark:text-rose-200'
              : `${modeCfg.softBadgeBg} ${modeCfg.softBadgeBorder} ${modeCfg.accentText}`
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="truncate">{synthesisError || copyFeedback}</span>
        </div>
      )}

      {/* Saved Reports & Cards List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin">
        {items.length === 0 ? (
          <div className={`h-full min-h-[180px] flex flex-col items-center justify-center p-6 text-center border-2 border-dashed ${modeCfg.cardBorder} rounded-xl ${modeCfg.cardMutedSurface}`}>
            <Pin className="w-8 h-8 text-slate-400 dark:text-slate-600 mb-2 rotate-45" />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {ui.canvasEmptyTitle}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 max-w-[220px]">
              {ui.canvasEmptyDesc}
            </p>
          </div>
        ) : (
          items.map((item, idx) => {
            const isReport = Boolean(item.savedReport);
            const isImage = item.itemType === 'image' && Boolean(item.thumbnailUrl || item.imageUrl);
            const thumb = item.thumbnailUrl || item.imageUrl;
            return (
              <div
                key={item.id}
                className={`p-3 rounded-xl ${modeCfg.cardMutedSurface} border ${modeCfg.cardBorder} ${modeCfg.accentHoverBorder} transition-all text-xs group relative shadow-sm space-y-1.5`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {isReport ? (
                      <BookOpen className={`w-3.5 h-3.5 ${modeCfg.accentText} shrink-0`} />
                    ) : isImage ? (
                      <ImageIcon className={`w-3.5 h-3.5 ${modeCfg.accentText} shrink-0`} />
                    ) : null}
                    <span className="font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                      {idx + 1}. {item.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    aria-label={item.title}
                    className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 text-slate-400 hover:text-rose-500 transition-opacity p-0.5 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isImage && thumb && (
                  <div className={`w-full h-28 rounded-lg overflow-hidden bg-slate-200/70 dark:bg-black/30 border ${modeCfg.cardBorder}`}>
                    <img
                      src={thumb}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="text-[10px] text-slate-500 font-mono truncate">
                  {isReport ? ui.canvasSavedReport : isImage ? ui.canvasSavedImage : ui.canvasSavedSource}: {item.source}
                </div>

                <p className="text-slate-600 dark:text-slate-300 line-clamp-2 text-[11px] leading-relaxed">
                  {item.snippet}
                </p>

                <div className="pt-1 flex items-center justify-between gap-2">
                  {isReport && item.savedReport ? (
                    <button
                      type="button"
                      onClick={() => onOpenSavedReport(item.savedReport!)}
                      className={`inline-flex items-center gap-1 text-[11px] font-bold ${modeCfg.accentText} hover:underline cursor-pointer`}
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>{ui.canvasViewReport}</span>
                    </button>
                  ) : item.url && item.url !== '#' ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1 text-[11px] ${modeCfg.accentText} hover:underline`}
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{ui.canvasOpenOrigin}</span>
                    </a>
                  ) : (
                    <span />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Canvas Footer: Synthesize Summary Report & Export MD / PDF */}
      <div className={`p-3 border-t ${modeCfg.cardBorder} ${modeCfg.cardMutedSurface} space-y-2 shrink-0`}>
        <button
          type="button"
          disabled={items.length === 0 || isSynthesizing}
          onClick={handleSynthesizeUnifiedReport}
          className={`w-full py-2.5 px-3 rounded-xl ${modeCfg.accentBg} ${modeCfg.accentBgHover} disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer`}
        >
          {isSynthesizing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          <span>
            {isSynthesizing ? ui.canvasSynthesizing : ui.canvasSynthesizeBtn}
          </span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleExportCanvasMarkdown}
            className="py-1.5 px-2.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{ui.canvasExportMd}</span>
          </button>

          <button
            type="button"
            disabled={items.length === 0 || isExportingPdf}
            onClick={handleExportCanvasPdf}
            className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {isExportingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5" />
            )}
            <span>{ui.canvasExportPdf}</span>
          </button>
        </div>

        {onOpenWorkspaceSave && (
          <div className="grid grid-cols-4 gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => onOpenWorkspaceSave('gmail')}
              className={`py-1.5 px-1.5 rounded-lg ${modeCfg.cardSurface} border ${modeCfg.cardBorder} hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer`}
              title="Gmail"
            >
              <Mail className="w-3 h-3 text-rose-500 shrink-0" />
              <span className="truncate">Gmail</span>
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => onOpenWorkspaceSave('keep')}
              className={`py-1.5 px-1.5 rounded-lg ${modeCfg.cardSurface} border ${modeCfg.cardBorder} hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer`}
              title="Google Keep"
            >
              <StickyNote className="w-3 h-3 text-amber-500 shrink-0" />
              <span className="truncate">Keep</span>
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => onOpenWorkspaceSave('docs')}
              className={`py-1.5 px-1.5 rounded-lg ${modeCfg.cardSurface} border ${modeCfg.cardBorder} hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer`}
              title="Google Docs"
            >
              <FileText className="w-3 h-3 text-indigo-500 shrink-0" />
              <span className="truncate">Docs</span>
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => onOpenWorkspaceSave('tasks')}
              className={`py-1.5 px-1.5 rounded-lg ${modeCfg.cardSurface} border ${modeCfg.cardBorder} hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer`}
              title="Google Tasks"
            >
              <ListTodo className="w-3 h-3 text-emerald-500 shrink-0" />
              <span className="truncate">ToDo</span>
            </button>
          </div>
        )}
      </div>

      {/* MODAL: Unified Synthesized Summary Report */}
      {synthesizedReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          onClick={() => setSynthesizedReport(null)}
        >
          <div
            className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4 max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className={`w-5 h-5 ${modeCfg.accentText}`} />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {synthesizedReport.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSynthesizedReport(null)}
                aria-label={ui.closeContent}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
              {synthesizedReport.reportMarkdown}
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => copyToClipboard(synthesizedReport.reportMarkdown, ui.canvasTitle)}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                {onOpenWorkspaceSave && (
                  <button
                    type="button"
                    onClick={() => {
                      setSynthesizedReport(null);
                      onOpenWorkspaceSave('gmail');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Gmail / Keep / Docs</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadSynthesizedMd}
                  className={`px-3 py-1.5 rounded-lg ${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white text-xs font-semibold flex items-center gap-1.5`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Markdown</span>
                </button>
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={handleDownloadSynthesizedPdf}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isExportingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSynthesizedReport(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs"
                >
                  {ui.closeContent}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
