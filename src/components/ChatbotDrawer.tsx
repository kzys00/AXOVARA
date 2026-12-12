import React, { useEffect, useRef, useState } from 'react';
import {
  CanvasItem,
  ChatMessage,
  SearchResultCard,
  SupportedLanguageCode,
} from '../types/search';
import { sendChatTurn } from '../utils/geminiClient';
import { Bot, Loader2, MessageSquare, Send, Trash2, X } from 'lucide-react';

interface ChatbotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  targetLanguage: SupportedLanguageCode;
  activeCards: SearchResultCard[];
  canvasItems: CanvasItem[];
}

export const ChatbotDrawer: React.FC<ChatbotDrawerProps> = ({
  isOpen,
  onClose,
  targetLanguage,
  activeCards,
  canvasItems,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [rolePreset, setRolePreset] = useState<'strategist' | 'critic' | 'tutor' | 'architect'>('strategist');
  const [modelMode, setModelMode] = useState<'balanced' | 'deep' | 'fast'>('balanced');
  const [includeContext, setIncludeContext] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  if (!isOpen) return null;

  const buildContextSummary = () => {
    if (!includeContext) return '';
    const cardLines = activeCards
      .slice(0, 6)
      .map((c) => `- [検索結果] ${c.title}: ${c.snippet}`)
      .join('\n');
    const canvasLines = canvasItems
      .slice(0, 6)
      .map((c) => `- [キャンバス保存] ${c.title}: ${c.snippet}`)
      .join('\n');
    return [cardLines, canvasLines].filter(Boolean).join('\n');
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setError(null);

    try {
      const res = await sendChatTurn({
        messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        rolePreset,
        modelMode,
        targetLanguage,
        searchContext: buildContextSummary(),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: res.reply,
          timestamp: Date.now(),
          modelLabel: res.modelUsed,
        },
      ]);
    } catch (err: any) {
      setError(err?.message || '応答の取得に失敗しました。');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Axovara AIアシスタント
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                検索結果や保存知見を踏まえたマルチターン対話
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                title="会話履歴をクリア"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Settings */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 text-xs bg-white dark:bg-slate-900">
          <div className="grid grid-cols-2 gap-2">
            <select
              value={rolePreset}
              onChange={(e) => setRolePreset(e.target.value as any)}
              aria-label="役割プリセット"
              className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            >
              <option value="strategist">役割: リサーチ参謀</option>
              <option value="critic">役割: 批判的レビューア</option>
              <option value="tutor">役割: 初心者チューター</option>
              <option value="architect">役割: 実装アーキテクト</option>
            </select>

            <select
              value={modelMode}
              onChange={(e) => setModelMode(e.target.value as any)}
              aria-label="推論モード"
              className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            >
              <option value="balanced">標準 (Hydrogen)</option>
              <option value="deep">深層推論 (High Think)</option>
              <option value="fast">高速 (Flash Lite)</option>
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeContext}
              onChange={(e) => setIncludeContext(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-cyan-600"
            />
            <span>現在の検索カード・キャンバス内容を参照して回答する</span>
          </label>
        </div>

        {/* Thread */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
          {messages.length === 0 && (
            <div className="py-12 text-center space-y-2 text-slate-500 dark:text-slate-400">
              <MessageSquare className="w-7 h-7 mx-auto opacity-70 text-cyan-600 dark:text-cyan-400" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                検索結果の比較・深掘り・実装方針など何でも相談できます
              </p>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] px-3.5 py-2.5 rounded-xl text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {m.text}
                {m.modelLabel && (
                  <div className="mt-1.5 text-[10px] opacity-60 font-mono">{m.modelLabel}</div>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-600 dark:text-cyan-400" />
                <span>回答を作成中...</span>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={handleSend}
          className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="質問や相談内容を入力..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="p-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
