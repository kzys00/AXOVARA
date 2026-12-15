import React from 'react';
import {
  ClarificationAnswer,
  ClarificationQuestion,
} from '../types/search';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  HelpCircle,
  Loader2,
  RotateCcw,
  SkipForward,
} from 'lucide-react';

interface ClarificationStepProps {
  query: string;
  attachedFileName?: string;
  questions: ClarificationQuestion[];
  answers: Record<string, string[]>;
  customNote: string;
  isLoadingQuestions: boolean;
  error: string | null;
  onSelectOption: (questionId: string, label: string, multiSelect?: boolean) => void;
  onCustomNoteChange: (note: string) => void;
  onStartResearch: (skipQuestions?: boolean) => void;
  onRetry?: () => void;
  onBackToHome: () => void;
}

const CATEGORY_LABEL: Record<string, string> = {
  expertise: '専門知識の有無・説明レベル',
  direction: '調査の方向性・着眼点',
  depth: '求める情報の深さ',
  scope: '対象範囲・比較軸',
};

export const ClarificationStep: React.FC<ClarificationStepProps> = ({
  query,
  attachedFileName,
  questions,
  answers,
  customNote,
  isLoadingQuestions,
  error,
  onSelectOption,
  onCustomNoteChange,
  onStartResearch,
  onRetry,
  onBackToHome,
}) => {
  const answeredCount = questions.filter((q) => (answers[q.id] || []).length > 0).length;

  return (
    <section className="space-y-5 py-2">
      {/* Step Header */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>入力画面に戻る</span>
          </button>

          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            ステップ 2 / 4 · AI掘り下げ質問（{answeredCount} / {questions.length || 0} 問回答済）
          </span>
        </div>

        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
            「{query}」をより的確に調査するための確認質問
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            どの方面を深く調べるかや、専門知識の有無に合わせて最適な公式サイト・論文をたどり、分かりやすい資料を作成します（最大7問）。
          </p>
          {attachedFileName && (
            <div className="inline-flex items-center gap-1.5 text-xs text-cyan-700 dark:text-cyan-400 font-medium pt-1">
              <FileText className="w-3.5 h-3.5" />
              <span>添付資料を参照中: {attachedFileName}</span>
            </div>
          )}
        </div>
      </div>

      {isLoadingQuestions && (
        <div className="py-16 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-3 text-center px-6">
          <Loader2 className="w-8 h-8 animate-spin text-cyan-600 dark:text-cyan-400" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              テーマと資料内容から掘り下げ質問を設計中...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              調査観点・専門レベルを確認するための選択式質問を用意しています
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-sm text-rose-800 dark:text-rose-200 space-y-2.5">
          <p className="font-bold">質問の生成中にエラーが発生しました</p>
          <p className="text-xs leading-relaxed">{error}</p>
          <div className="flex items-center flex-wrap gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 hover:bg-rose-100/60 text-xs font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>質問生成を再試行</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onStartResearch(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold"
            >
              <span>質問をスキップして調査を開始</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {!isLoadingQuestions && questions.length > 0 && (
        <div className="space-y-4">
          {questions.map((q, idx) => {
            const selected = answers[q.id] || [];
            return (
              <div
                key={q.id}
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-cyan-700 dark:text-cyan-400 flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>
                      質問 {idx + 1} · {CATEGORY_LABEL[q.category] || '詳細設定'}
                    </span>
                  </span>
                  <span>{q.multiSelect ? '複数選択可' : '1つ選択'}</span>
                </div>

                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                  {q.question}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {q.options.map((opt) => {
                    const isSelected = selected.includes(opt.label);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onSelectOption(q.id, opt.label, q.multiSelect)}
                        className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-2.5 ${
                          isSelected
                            ? 'bg-cyan-50 dark:bg-cyan-950/50 border-cyan-500 text-slate-900 dark:text-white'
                            : 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-cyan-400 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            isSelected
                              ? 'bg-cyan-600 border-cyan-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold leading-snug">
                            {opt.label}
                          </div>
                          {opt.description && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {opt.description}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Optional Extra Guidance */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <label
              htmlFor="clarification-note"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              追加で重視したい条件や要望があれば入力（任意）
            </label>
            <input
              id="clarification-note"
              type="text"
              value={customNote}
              onChange={(e) => onCustomNoteChange(e.target.value)}
              placeholder="例: 専門用語はできるだけ日本語に言い換えてほしい、最新2025〜2026年の公式データを優先など"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Action Footer */}
          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <button
              type="button"
              onClick={() => onStartResearch(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <SkipForward className="w-4 h-4" />
              <span>質問をスキップしてすぐ調査</span>
            </button>

            <button
              type="button"
              onClick={() => onStartResearch(false)}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              <span>この条件で芋づる式調査を開始</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
