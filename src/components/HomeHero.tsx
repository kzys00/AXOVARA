import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  FileSpreadsheet,
  FileText,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Microscope,
  Paperclip,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { RecentSearchEntry, SupportedLanguageCode } from '../types/search';
import { SAMPLE_QUERIES } from '../data/mockData';
import { getUiText } from '../utils/i18n';
import { analyzeUploadedDocument, transcribeAudioFile } from '../utils/geminiClient';

interface HomeHeroProps {
  query: string;
  onQueryChange: (q: string) => void;
  targetLanguage: SupportedLanguageCode;
  attachedFileName: string;
  attachedFileContext: string;
  onAttachFile: (fileName: string, fileContext: string) => void;
  onClearAttachedFile: () => void;
  recentSearches: RecentSearchEntry[];
  recentUpdatedAt: string;
  isRefreshingRecent: boolean;
  onRefreshRecent: () => void;
  useLocation: boolean;
  onToggleLocation: () => void;
  locationLabel?: string;
  onStartFlow: (q: string) => void;
  isBusy: boolean;
  onOpenVoiceModal: (mode: 'voice' | 'translate') => void;
  onOpenResearchModal: () => void;
  onOpenDocsModal: () => void;
}

function pcmFloat32ToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.webm', '.m4a', '.ogg', '.aac', '.flac'];

export const HomeHero: React.FC<HomeHeroProps> = ({
  query,
  onQueryChange,
  targetLanguage,
  attachedFileName,
  attachedFileContext,
  onAttachFile,
  onClearAttachedFile,
  recentSearches,
  recentUpdatedAt,
  isRefreshingRecent,
  onRefreshRecent,
  useLocation,
  onToggleLocation,
  locationLabel,
  onStartFlow,
  isBusy,
  onOpenVoiceModal,
  onOpenResearchModal,
  onOpenDocsModal,
}) => {
  const ui = getUiText(targetLanguage);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  // Live microphone transcription state (/ws/live-transcribe)
  const [isRecording, setIsRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const latestQueryRef = useRef(query);
  latestQueryRef.current = query;

  const stopLiveTranscribe = () => {
    try {
      processorRef.current?.disconnect();
    } catch {}
    processorRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setIsRecording(false);
    setInterimTranscript('');
  };

  useEffect(() => {
    return () => {
      stopLiveTranscribe();
    };
  }, []);

  const toggleLiveTranscribe = async () => {
    if (isRecording) {
      stopLiveTranscribe();
      return;
    }
    setMicError(null);
    setInterimTranscript('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioCtx = new AudioContext({ sampleRate: 16000 });
      audioCtxRef.current = audioCtx;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${proto}//${window.location.host}/ws/live-transcribe?lang=${encodeURIComponent(targetLanguage)}`
      );
      wsRef.current = ws;

      ws.onopen = () => {
        setIsRecording(true);
        const source = audioCtx.createMediaStreamSource(stream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const b64 = pcmFloat32ToBase64(ev.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: b64 }));
        };

        source.connect(processor);
        processor.connect(audioCtx.destination);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'interim_transcript' && msg.text) {
            setInterimTranscript(String(msg.text));
          } else if (msg.type === 'transcript' && msg.text) {
            const added = String(msg.text).trim();
            if (added) {
              const prev = latestQueryRef.current.trim();
              onQueryChange(prev ? `${prev} ${added}` : added);
            }
            setInterimTranscript('');
          } else if (msg.type === 'error') {
            setMicError(msg.message || 'リアルタイム文字起こしに失敗しました。');
            stopLiveTranscribe();
          }
        } catch {}
      };

      ws.onerror = () => {
        setMicError('音声文字起こし接続に失敗しました。マイク権限をご確認ください。');
        stopLiveTranscribe();
      };

      ws.onclose = () => {
        setIsRecording(false);
      };
    } catch (err: any) {
      setMicError(err?.message || 'マイクの使用が許可されていません。');
      stopLiveTranscribe();
    }
  };

  const handleInlineFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsProcessingFile(true);
    setFileError(null);
    try {
      const lower = file.name.toLowerCase();
      const isAudio =
        file.type.startsWith('audio/') || AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));

      if (isAudio) {
        const res = await transcribeAudioFile(file, targetLanguage);
        onAttachFile(res.fileName, res.transcript);
        if (!query.trim() && res.transcript) {
          onQueryChange(res.transcript.slice(0, 180));
        }
      } else {
        const res = await analyzeUploadedDocument(file, query.trim(), targetLanguage);
        const contextText = [
          res.summary,
          ...res.keyPoints.slice(0, 5).map((kp) => `${kp.location}: ${kp.point}`),
        ]
          .filter(Boolean)
          .join('\n');
        onAttachFile(res.fileName, contextText);
      }
    } catch (err: any) {
      setFileError(err?.message || 'アップロードファイルの解析に失敗しました。');
    } finally {
      setIsProcessingFile(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && query.trim() && !isBusy && !isProcessingFile) {
      onStartFlow(query.trim());
    }
  };

  const formatTimeLabel = (iso: string) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div className="space-y-8 py-4 sm:py-6">
      {/* Centered Brand Hero & Step 1 Input */}
      <div className="flex flex-col items-center text-center space-y-5 pt-2">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/Aether_Logo_a783cb4f.svg"
            alt="Axovara Logo"
            className="w-14 h-14 object-contain"
          />
          <div className="text-left">
            <div className="flex items-center gap-2">
              <h1 className="text-3xl sm:text-4xl font-black tracking-wide text-slate-900 dark:text-white font-['Outfit']">
                AXOVARA
              </h1>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                {ui.betaBadge}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {ui.tagline}
            </p>
          </div>
        </div>

        {/* Main Step-1 Research Box (Supports File Upload + Voice Transcription + Topic Prompt) */}
        <div className="w-full max-w-2xl space-y-3">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 focus-within:border-cyan-500 shadow-lg shadow-slate-200/60 dark:shadow-slate-950/40 transition-colors overflow-hidden">
            <div className="relative flex items-center">
              <Search className="w-5 h-5 text-slate-400 absolute left-4 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={ui.searchPlaceholder}
                className="w-full pl-12 pr-36 py-4 bg-transparent text-slate-900 dark:text-slate-100 placeholder-slate-400 text-sm sm:text-base focus:outline-none"
                autoFocus
              />

              <div className="absolute right-2.5 flex items-center gap-1.5">
                {query && (
                  <button
                    type="button"
                    onClick={() => onQueryChange('')}
                    aria-label="入力内容を消去"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy || !query.trim() || isProcessingFile}
                  onClick={() => onStartFlow(query.trim())}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{isBusy ? ui.searching : ui.searchAction}</span>
                </button>
              </div>
            </div>

            {/* Step 1 Input Action Strip: Upload Docs/Audio, Live Mic Dictation, Location */}
            <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2 flex-wrap text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.mp3,.wav,.webm,.m4a,.ogg"
                  onChange={handleInlineFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isProcessingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-cyan-500 text-slate-700 dark:text-slate-200 font-medium whitespace-nowrap shrink-0 transition-colors"
                >
                  {isProcessingFile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-600" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                  )}
                  <span>{isProcessingFile ? '読み込み中...' : '資料・音声を添付'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleLiveTranscribe}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isRecording
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-cyan-500 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {isRecording ? (
                    <MicOff className="w-3.5 h-3.5 animate-pulse" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                  )}
                  <span>{isRecording ? '文字起こし停止' : '音声で入力'}</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleLocation}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium whitespace-nowrap shrink-0 transition-colors ${
                    useLocation
                      ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-500 text-cyan-700 dark:text-cyan-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-cyan-500 text-slate-600 dark:text-slate-400'
                  }`}
                  title="地図・周辺情報調査に現在地を利用"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{useLocation ? locationLabel || '現在地連携 ON' : '現在地連携'}</span>
                </button>
              </div>

              <span className="text-[11px] text-slate-400 hidden sm:inline">
                次にAIが最大7問で方向性・専門度を確認します
              </span>
            </div>
          </div>

          {/* Live interim speech indicator */}
          {interimTranscript && (
            <div className="text-left px-3.5 py-2 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 text-xs text-cyan-800 dark:text-cyan-200">
              聞き取り中: {interimTranscript}
            </div>
          )}

          {/* Attached File / Audio Context Banner */}
          {attachedFileName && (
            <div className="text-left p-3 rounded-xl bg-white dark:bg-slate-900 border border-cyan-300 dark:border-cyan-800 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <Paperclip className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    添付済み: {attachedFileName}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                    {attachedFileContext}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClearAttachedFile}
                aria-label="添付資料を削除"
                className="p-1 rounded-md text-slate-400 hover:text-rose-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {(fileError || micError) && (
            <div className="text-left p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {fileError || micError}
            </div>
          )}

          {/* Sample Queries */}
          <div className="flex items-center justify-center flex-wrap gap-2 text-xs">
            {SAMPLE_QUERIES.map((sq, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onStartFlow(sq)}
                className="px-3 py-1 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 transition-colors"
              >
                {sq}
              </button>
            ))}
          </div>

          {/* Left-Aligned Vertically Stacked Recent Searches (Hourly Auto-Refresh) */}
          <div className="pt-3 text-left">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    {ui.recentSearchesTitle}
                  </h2>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="tabular-nums">
                    {ui.recentSearchesSubtitle}
                    {recentUpdatedAt ? ` · ${formatTimeLabel(recentUpdatedAt)}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={onRefreshRecent}
                    disabled={isRefreshingRecent}
                    aria-label="最近の検索を更新"
                    className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors"
                    title="今すぐ更新"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isRefreshingRecent ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>
              </div>

              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentSearches.map((entry, idx) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => onStartFlow(entry.query)}
                      className="w-full py-2.5 text-left flex items-start justify-between gap-3 group hover:bg-slate-50 dark:hover:bg-slate-950/60 px-2 -mx-2 rounded-lg transition-colors"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors truncate">
                          {idx + 1}. {entry.query}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {entry.category} · {entry.summaryHint}
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 shrink-0 mt-1" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* 3 Capability Shortcuts */}
      <div className="w-full max-w-3xl mx-auto grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onOpenVoiceModal('voice')}
          className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 text-left transition-all space-y-1"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Mic className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <span>音声対話＆同時通訳</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            声で会話して調査テーマを探索、またはリアルタイム音声翻訳
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenResearchModal}
          className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 text-left transition-all space-y-1"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Microscope className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>自律型詳細リサーチ</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            複数視点でWeb一次情報を自動調査し出典付きレポート生成
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenDocsModal}
          className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 text-left transition-all space-y-1"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>資料・音声ファイル読解</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            PDF・Office資料・音声録音から根拠付きで文字起こし＆要約
          </p>
        </button>
      </div>
    </div>
  );
};
