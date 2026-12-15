import React, { useEffect, useState } from 'react';
import {
  CardGroundedSummary,
  SearchResultCard,
  SupportedLanguageCode,
} from '../types/search';
import { summarizeCardGrounded } from '../utils/geminiClient';
import {
  BookOpenCheck,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  Loader2,
  Plus,
  Quote,
  RefreshCw,
  X,
  AlertCircle,
} from 'lucide-react';

interface CardSummaryModalProps {
  card: SearchResultCard | null;
  targetLanguage: SupportedLanguageCode;
  onClose: () => void;
  onAddToCanvas: (card: SearchResultCard) => void;
  isItemInCanvas: (id: string) => boolean;
}

function renderHighlightedText(fullText: string, activeQuote: string | null) {
  if (!activeQuote || activeQuote.trim().length < 3) {
    return <span>{fullText}</span>;
  }
  const idx = fullText.toLowerCase().indexOf(activeQuote.trim().toLowerCase());
  if (idx === -1) {
    return <span>{fullText}</span>;
  }
  const before = fullText.slice(0, idx);
  const match = fullText.slice(idx, idx + activeQuote.trim().length);
  const after = fullText.slice(idx + activeQuote.trim().length);

  return (
    <>
      <span>{before}</span>
      <mark className="px-1 py-0.5 rounded bg-amber-200 dark:bg-amber-500/40 text-slate-950 dark:text-amber-100 font-semibold">
        {match}
      </mark>
      <span>{after}</span>
    </>
  );
}

export const CardSummaryModal: React.FC<CardSummaryModalProps> = ({
  card,
  targetLanguage,
  onClose,
  onAddToCanvas,
  isItemInCanvas,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaryData, setSummaryData] = useState<CardGroundedSummary | null>(null);
  const [fetchPageBody, setFetchPageBody] = useState(true);
  const [selectedQuoteIdx, setSelectedQuoteIdx] = useState<number | null>(null);

  const runSummarize = async (targetCard: SearchResultCard, includePage: boolean) => {
    setLoading(true);
    setError(null);
    setSelectedQuoteIdx(null);
    try {
      const res = await summarizeCardGrounded(targetCard, targetLanguage, includePage);
      setSummaryData(res);
      if (res.evidencePoints.length > 0) {
        setSelectedQuoteIdx(0);
      }
    } catch (err: any) {
      setError(err?.message || '要約の生成中にエラーが発生しました。');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (card) {
      runSummarize(card, fetchPageBody);
    } else {
      setSummaryData(null);
      setError(null);
    }
  }, [card?.id, targetLanguage]);

  if (!card) return null;

  const activePoint =
    selectedQuoteIdx !== null && summaryData?.evidencePoints[selectedQuoteIdx]
      ? summaryData.evidencePoints[selectedQuoteIdx]
      : null;

  const inCanvas = isItemInCanvas(card.id);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50 dark:bg-slate-950/60">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700 dark:text-indigo-400">
              <BookOpenCheck className="w-4 h-4 shrink-0" />
              <span>知見カード根拠明記AI要約（カード本文・参照ページのみを精読）</span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
              {card.originalTitle || card.title}
            </h3>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
              <span>{card.source}</span>
              {card.url && (
                <a
                  href={card.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <span>元ページを開く</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Options Bar */}
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2 bg-white dark:bg-slate-900 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={fetchPageBody}
              onChange={(e) => {
                const next = e.target.checked;
                setFetchPageBody(next);
                runSummarize(card, next);
              }}
              className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
            />
            <span>リンク先のWebページ本文も読み込んで根拠に含める</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => runSummarize(card, fetchPageBody)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>再精読</span>
            </button>
            <button
              type="button"
              onClick={() => onAddToCanvas(card)}
              disabled={inCanvas}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-emerald-600 text-white font-semibold transition-colors"
            >
              {inCanvas ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{inCanvas ? 'キャンバス済' : 'キャンバスへ追加'}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-600 dark:text-slate-300">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-600 dark:text-indigo-400" />
              <p className="text-sm font-medium">知見カードの本文を精読し、引用箇所を照合中...</p>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">要約を生成できませんでした</p>
                <p className="text-xs mt-1">{error}</p>
              </div>
            </div>
          ) : summaryData ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Easy Summary + Cited Evidence Points */}
              <div className="lg:col-span-7 space-y-4">
                <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-2">
                  <div className="text-xs font-bold text-indigo-800 dark:text-indigo-300 flex items-center justify-between">
                    <span>わかりやすい要約（資料内容のみに基づく）</span>
                    {summaryData.pageContentFetched && (
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        ページ本文照合済
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                    {summaryData.easySummary}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <FileSearch className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>要点と参照元箇所（クリックすると右側の該当本文をハイライト）</span>
                  </div>

                  {summaryData.evidencePoints.map((ep, idx) => {
                    const active = selectedQuoteIdx === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedQuoteIdx(idx)}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all space-y-2 ${
                          active
                            ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-400 dark:border-amber-600 shadow-sm'
                            : 'bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-indigo-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                            {idx + 1}. {ep.point}
                          </p>
                          <span
                            className={`shrink-0 text-[11px] font-medium px-2 py-0.5 rounded ${
                              ep.verifiedInText
                                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            出典: {ep.sourceSection}
                          </span>
                        </div>

                        <div className="flex items-start gap-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/90 p-2 rounded-lg border border-slate-200/70 dark:border-slate-800">
                          <Quote className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                          <span className="leading-relaxed">「{ep.exactQuote}」</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right: Original Card Source Sections with live quote highlighting */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  参照したカード本文・ページ原文
                </div>
                <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
                  {summaryData.sourceSections.map((sec) => {
                    const isMatchedSection = activePoint?.sourceSection === sec.label;
                    return (
                      <div
                        key={sec.id}
                        className={`p-3 rounded-xl border text-xs space-y-1 transition-colors ${
                          isMatchedSection
                            ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-400 dark:border-amber-600'
                            : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                          <span>[{sec.label}]</span>
                          {isMatchedSection && (
                            <span className="text-[10px] text-amber-700 dark:text-amber-300 font-semibold">
                              引用元
                            </span>
                          )}
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                          {renderHighlightedText(
                            sec.text,
                            activePoint ? activePoint.exactQuote : null
                          )}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
