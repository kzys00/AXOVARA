import React, { useState } from 'react';
import { SearchResultCard, SupportedLanguageCode, WebSource } from '../types/search';
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Microscope,
  Plus,
  X,
} from 'lucide-react';

interface DeepResearchModalProps {
  isOpen: boolean;
  initialQuery: string;
  targetLanguage: SupportedLanguageCode;
  onClose: () => void;
  onAddToCanvas: (card: SearchResultCard) => void;
  isItemInCanvas: (id: string) => boolean;
}

interface ResearchStep {
  id: string;
  status: 'running' | 'done';
  label: string;
  detail?: string;
}

export const DeepResearchModal: React.FC<DeepResearchModalProps> = ({
  isOpen,
  initialQuery,
  targetLanguage,
  onClose,
  onAddToCanvas,
  isItemInCanvas,
}) => {
  const [topic, setTopic] = useState(initialQuery);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<ResearchStep[]>([]);
  const [sources, setSources] = useState<WebSource[]>([]);
  const [report, setReport] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const startResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || running) return;

    setRunning(true);
    setSteps([]);
    setSources([]);
    setReport('');
    setError(null);

    try {
      const response = await fetch('/api/deep-research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: topic.trim(), targetLanguage }),
      });

      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'リサーチの開始に失敗しました。');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const eventMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;

          const eventName = eventMatch[1].trim();
          const payload = JSON.parse(dataMatch[1]);

          if (eventName === 'step') {
            setSteps((prev) => {
              const idx = prev.findIndex((s) => s.id === payload.id);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = payload;
                return next;
              }
              return [...prev, payload];
            });
          } else if (eventName === 'source') {
            setSources((prev) =>
              prev.some((s) => s.url === payload.url) ? prev : [...prev, payload]
            );
          } else if (eventName === 'report') {
            setReport(payload.report || '');
            if (Array.isArray(payload.sources)) {
              setSources(payload.sources);
            }
          } else if (eventName === 'error') {
            setError(payload.message || 'リサーチ中にエラーが発生しました。');
          }
        }
      }
    } catch (err: any) {
      setError(err?.message || '詳細調査の実行に失敗しました。');
    } finally {
      setRunning(false);
    }
  };

  const canvasId = `deep-research-${topic.trim().slice(0, 24)}`;
  const added = isItemInCanvas(canvasId);

  const handleSaveReport = () => {
    if (!report) return;
    onAddToCanvas({
      id: canvasId,
      title: `詳細調査レポート: ${topic.trim()}`,
      originalTitle: topic.trim(),
      source: 'Axovara Deep Research',
      sourceType: 'paper',
      url: sources[0]?.url || '#',
      lens: ['all', 'expert'],
      credibilityScore: 96,
      year: '2026',
      snippet: report.slice(0, 320),
      keyPoints: sources.slice(0, 4).map((s) => `${s.title} (${s.domain})`),
      tags: ['詳細調査', '一次ソース統合'],
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <Microscope className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                自律型詳細リサーチ（Multi-Step Web Research）
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                研究計画を自動分解し、複数の視点からWeb一次情報を横断収集して出典付きレポートを作成します
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <form onSubmit={startResearch} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="調査したいテーマを入力してください..."
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={!topic.trim() || running}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold disabled:opacity-50 whitespace-nowrap"
            >
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Microscope className="w-4 h-4" />}
              <span>{running ? '調査実行中...' : '詳細調査を開始'}</span>
            </button>
          </form>

          {steps.length > 0 && (
            <div className="space-y-2 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">進行状況</div>
              {steps.map((s) => (
                <div key={s.id} className="flex items-start gap-2.5 text-xs">
                  {s.status === 'running' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-cyan-600 dark:text-cyan-400 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{s.label}</div>
                    {s.detail && <div className="text-slate-500 dark:text-slate-400 mt-0.5">{s.detail}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {sources.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                収集した参照ソース（{sources.length} 件）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                {sources.map((s, idx) => (
                  <a
                    key={idx}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 text-xs transition-colors"
                  >
                    <span className="truncate text-slate-800 dark:text-slate-200 font-medium">
                      [{idx + 1}] {s.title}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          {report && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">統合レポート</h4>
                <button
                  type="button"
                  onClick={handleSaveReport}
                  disabled={added}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:bg-emerald-600 text-white text-xs font-semibold"
                >
                  {added ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{added ? 'キャンバス済' : 'キャンバスに保存'}</span>
                </button>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                {report}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
