import React, { useState } from 'react';
import {
  CanvasItem,
  ResearchReport,
  SearchResultCard,
  SupportedLanguageCode,
} from '../types/search';
import {
  buildCanvasMarkdown,
  stripCitationsFromReportText,
} from '../utils/researchHelpers';
import {
  downloadMarkdownFile,
  downloadPdfFromDocument,
} from '../utils/exportUtils';
import { synthesizeCanvasReport } from '../utils/geminiClient';
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Pin,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

interface ActionCanvasProps {
  items: CanvasItem[];
  targetLanguage: SupportedLanguageCode;
  onRemoveItem: (id: string) => void;
  onClearCanvas: () => void;
  onDropCard: (card: SearchResultCard) => void;
  onOpenSavedReport: (report: ResearchReport) => void;
  isSearchActive?: boolean;
}

export const ActionCanvas: React.FC<ActionCanvasProps> = ({
  items,
  targetLanguage,
  onRemoveItem,
  onClearCanvas,
  onDropCard,
  onOpenSavedReport,
  isSearchActive = false,
}) => {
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
        const card: SearchResultCard = JSON.parse(dataStr);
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
          body: [item.snippet, ...item.keyPoints.map((kp) => `・${kp}`)]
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
      className={`rounded-2xl border transition-all duration-200 flex flex-col bg-white/95 dark:bg-slate-900/90 backdrop-blur-md shadow-xl dark:shadow-2xl overflow-hidden ${
        isSearchActive
          ? 'h-[calc(100vh-10rem)] max-h-[calc(100vh-10rem)]'
          : 'h-[calc(100vh-6.75rem)] max-h-[calc(100vh-6.75rem)]'
      } ${
        isDragOver
          ? 'border-cyan-500 ring-4 ring-cyan-500/20 bg-cyan-50/50 dark:bg-slate-900/95'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Top Bar */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0 bg-slate-50/80 dark:bg-slate-950/40">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-400 border border-cyan-300 dark:border-cyan-800">
            <ClipboardCheck className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 font-['Outfit']">
              <span>アクション・キャンバス</span>
              <span className="text-xs font-mono text-cyan-700 dark:text-cyan-400 tabular-nums">
                ({items.length})
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              調査結果の保存・見返し・統合レポートDL
            </p>
          </div>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearCanvas}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="キャンバスをクリア"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Feedback Banner */}
      {(copyFeedback || synthesisError) && (
        <div
          className={`mx-3 mt-2 p-2 rounded-lg text-xs flex items-center gap-2 ${
            synthesisError
              ? 'bg-rose-50 dark:bg-rose-950 border border-rose-300 text-rose-800 dark:text-rose-200'
              : 'bg-cyan-100 dark:bg-cyan-950 border border-cyan-400 text-cyan-800 dark:text-cyan-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="truncate">{synthesisError || copyFeedback}</span>
        </div>
      )}

      {/* Saved Reports & Cards List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin">
        {items.length === 0 ? (
          <div className="h-full min-h-[180px] flex flex-col items-center justify-center p-6 text-center border-2 border-dashed border-slate-300 dark:border-slate-800/80 rounded-xl bg-slate-50/50 dark:bg-slate-950/40">
            <Pin className="w-8 h-8 text-slate-400 dark:text-slate-600 mb-2 rotate-45" />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              調査レポート・知見をここに保存
            </p>
            <p className="text-[11px] text-slate-500 mt-1 max-w-[220px]">
              「調査結果をキャンバスに保存」すると、いつでも見返したり複数調査を統合要約してMD/PDF出力できます
            </p>
          </div>
        ) : (
          items.map((item, idx) => {
            const isReport = Boolean(item.savedReport);
            return (
              <div
                key={item.id}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 dark:hover:border-slate-700 transition-all text-xs group relative shadow-sm space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {isReport && (
                      <BookOpen className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                    )}
                    <span className="font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                      {idx + 1}. {item.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    aria-label={`${item.title}を削除`}
                    className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 text-slate-400 hover:text-rose-500 transition-opacity p-0.5 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-[10px] text-slate-500 font-mono truncate">
                  {isReport ? '保存済み調査レポート' : '出典'}: {item.source}
                </div>

                <p className="text-slate-600 dark:text-slate-300 line-clamp-2 text-[11px] leading-relaxed">
                  {item.snippet}
                </p>

                <div className="pt-1 flex items-center justify-between gap-2">
                  {isReport && item.savedReport ? (
                    <button
                      type="button"
                      onClick={() => onOpenSavedReport(item.savedReport!)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-700 dark:text-cyan-400 hover:underline"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>保存した調査レポートを見返す</span>
                    </button>
                  ) : item.url && item.url !== '#' ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-cyan-700 dark:text-cyan-400 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>元サイトを開く</span>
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
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 space-y-2 shrink-0">
        <button
          type="button"
          disabled={items.length === 0 || isSynthesizing}
          onClick={handleSynthesizeUnifiedReport}
          className="w-full py-2.5 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
        >
          {isSynthesizing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          <span>
            {isSynthesizing
              ? '保存データから統合要約を作成中...'
              : '集めた調査結果から統合要約レポート作成'}
          </span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleExportCanvasMarkdown}
            className="py-1.5 px-2.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            title="キャンバス全体をMarkdown形式で保存"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Markdown出力</span>
          </button>

          <button
            type="button"
            disabled={items.length === 0 || isExportingPdf}
            onClick={handleExportCanvasPdf}
            className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            title="キャンバス全体をPDF形式で保存"
          >
            {isExportingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5" />
            )}
            <span>PDF出力</span>
          </button>
        </div>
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
                <Sparkles className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {synthesizedReport.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSynthesizedReport(null)}
                aria-label="閉じる"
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
                onClick={() => copyToClipboard(synthesizedReport.reportMarkdown, '統合要約レポート')}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>テキストコピー</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadSynthesizedMd}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Markdown DL</span>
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
                  <span>PDF DL</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSynthesizedReport(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs"
                >
                  閉じる
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
