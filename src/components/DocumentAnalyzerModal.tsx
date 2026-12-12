import React, { useRef, useState } from 'react';
import {
  DocumentAnalysisResult,
  SearchResultCard,
  SupportedLanguageCode,
} from '../types/search';
import { analyzeUploadedDocument, transcribeAudioFile } from '../utils/geminiClient';
import {
  Check,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  Upload,
  X,
} from 'lucide-react';

interface DocumentAnalyzerModalProps {
  isOpen: boolean;
  targetLanguage: SupportedLanguageCode;
  onClose: () => void;
  onAddToCanvas: (card: SearchResultCard) => void;
  isItemInCanvas: (id: string) => boolean;
}

export const DocumentAnalyzerModal: React.FC<DocumentAnalyzerModalProps> = ({
  isOpen,
  targetLanguage,
  onClose,
  onAddToCanvas,
  isItemInCanvas,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DocumentAnalysisResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) {
      setSelectedFile(f);
      setError(null);
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setLoading(true);
    setError(null);
    try {
      const lower = selectedFile.name.toLowerCase();
      const isAudio =
        selectedFile.type.startsWith('audio/') ||
        ['.mp3', '.wav', '.webm', '.m4a', '.ogg'].some((ext) => lower.endsWith(ext));

      if (isAudio) {
        const audioRes = await transcribeAudioFile(selectedFile, targetLanguage);
        setResult({
          fileName: audioRes.fileName,
          mimeType: selectedFile.type || 'audio/mpeg',
          summary: audioRes.transcript,
          keyPoints: [
            {
              point: '音声ファイル文字起こし全文',
              location: '音声トラック',
              quote: audioRes.transcript.slice(0, 140),
            },
          ],
          answer: '',
        });
      } else {
        const res = await analyzeUploadedDocument(selectedFile, question, targetLanguage);
        setResult(res);
      }
    } catch (err: any) {
      setError(err?.message || 'ドキュメントの解析に失敗しました。');
    } finally {
      setLoading(false);
    }
  };

  const resultCardId = result ? `doc-${result.fileName}` : '';
  const added = result ? isItemInCanvas(resultCardId) : false;

  const handleSaveToCanvas = () => {
    if (!result) return;
    onAddToCanvas({
      id: resultCardId,
      title: `資料分析: ${result.fileName}`,
      originalTitle: result.fileName,
      source: 'アップロード資料分析',
      sourceType: 'official',
      url: '#',
      lens: ['all', 'expert'],
      credibilityScore: 98,
      year: '2026',
      snippet: result.summary,
      keyPoints: result.keyPoints.map((kp) => `[${kp.location}] ${kp.point}`),
      tags: ['資料分析', result.fileName.split('.').pop()?.toUpperCase() || 'DOC'],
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
            <FileSpreadsheet className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ドキュメント＆資料分析（PDF / Word / Excel / PowerPoint）
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                資料を直接読み込み、出典箇所付きで要点要約・表データ抽出・質疑応答を行います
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
          <form onSubmit={handleAnalyze} className="space-y-3">
            <div
              onClick={() => fileInputRef.current?.click()}
              className="p-6 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-cyan-500 dark:hover:border-cyan-500 bg-slate-50 dark:bg-slate-950/50 text-center cursor-pointer transition-colors"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.mp3,.wav,.webm,.m4a,.ogg"
                onChange={handleFileChange}
                className="hidden"
              />
              <Upload className="w-7 h-7 mx-auto mb-2 text-cyan-600 dark:text-cyan-400" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {selectedFile ? selectedFile.name : 'クリックして資料または音声ファイルを選択（最大20MB）'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                対応形式: .pdf, .docx, .xlsx, .pptx, .csv, .md, .txt, .mp3, .wav, .m4a
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="この資料について質問したいことがあれば入力（任意）"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                disabled={!selectedFile || loading}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold disabled:opacity-50 whitespace-nowrap"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                <span>{loading ? '解析中...' : '資料を解析'}</span>
              </button>
            </div>
          </form>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  解析結果: {result.fileName}
                </h4>
                <button
                  type="button"
                  onClick={handleSaveToCanvas}
                  disabled={added}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:bg-emerald-600 text-white text-xs font-semibold"
                >
                  {added ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{added ? 'キャンバス済' : 'キャンバスに保存'}</span>
                </button>
              </div>

              <div className="p-4 rounded-xl bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/70 space-y-1.5">
                <div className="text-xs font-bold text-cyan-800 dark:text-cyan-300">要約</div>
                <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                  {result.summary}
                </p>
              </div>

              {result.answer && (
                <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-1.5">
                  <div className="text-xs font-bold text-indigo-800 dark:text-indigo-300">質問への回答</div>
                  <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                    {result.answer}
                  </p>
                </div>
              )}

              {result.keyPoints.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    抽出された重要ポイントと出典箇所
                  </div>
                  <div className="space-y-2">
                    {result.keyPoints.map((kp, i) => (
                      <div
                        key={i}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                            {kp.point}
                          </span>
                          <span className="shrink-0 px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                            {kp.location}
                          </span>
                        </div>
                        {kp.quote && (
                          <p className="text-slate-600 dark:text-slate-400">
                            引用: 「{kp.quote}」
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {result.extractedTable &&
                result.extractedTable.headers?.length > 0 &&
                result.extractedTable.rows?.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
                        <tr>
                          {result.extractedTable.headers.map((h, i) => (
                            <th key={i} className="px-3 py-2 font-semibold border-b border-slate-200 dark:border-slate-800">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {result.extractedTable.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="px-3 py-2 text-slate-700 dark:text-slate-300">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
