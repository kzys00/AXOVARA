import React, { useEffect, useRef, useState } from 'react';
import { SupportedLanguageCode } from '../types/search';
import { SUPPORTED_LANGUAGES } from '../utils/i18n';
import {
  Languages,
  Loader2,
  Mic,
  MicOff,
  Search,
  Send,
  Volume2,
  X,
} from 'lucide-react';

interface VoiceLiveModalProps {
  isOpen: boolean;
  initialMode: 'voice' | 'translate';
  targetLanguage: SupportedLanguageCode;
  onClose: () => void;
  onTriggerSearch: (query: string) => void;
}

interface TranscriptEntry {
  id: string;
  speaker: 'user' | 'ai' | 'system';
  text: string;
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

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export const VoiceLiveModal: React.FC<VoiceLiveModalProps> = ({
  isOpen,
  initialMode,
  targetLanguage,
  onClose,
  onTriggerSearch,
}) => {
  const [mode, setMode] = useState<'voice' | 'translate'>(initialMode);
  const [translateLang, setTranslateLang] = useState<SupportedLanguageCode>(
    targetLanguage === 'ja' ? 'en' : targetLanguage
  );
  const [status, setStatus] = useState<'idle' | 'connecting' | 'active' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [textInput, setTextInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setTranslateLang(targetLanguage === 'ja' ? 'en' : targetLanguage);
    } else {
      stopSession();
    }
    return () => {
      stopSession();
    };
  }, [isOpen, initialMode]);

  const clearScheduledAudio = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {}
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  };

  const playPcmChunk = (base64: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const samples = base64PcmToFloat32(base64);
    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
    };
  };

  const stopSession = () => {
    clearScheduledAudio();
    try {
      processorRef.current?.disconnect();
    } catch {}
    processorRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setStatus('idle');
    setAiBusy(false);
  };

  const startSession = async (chosenMode: 'voice' | 'translate') => {
    stopSession();
    setStatus('connecting');
    setErrorMsg(null);
    setTranscripts([]);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const path = chosenMode === 'translate' ? '/ws/live-translate' : '/ws/live-voice';
      const langParam = chosenMode === 'translate' ? translateLang : targetLanguage;
      const ws = new WebSocket(`${proto}//${window.location.host}${path}?lang=${encodeURIComponent(langParam)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const b64 = pcmFloat32ToBase64(ev.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: b64 }));
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ready') {
            setStatus('active');
            setTranscripts([
              {
                id: `sys-${Date.now()}`,
                speaker: 'system',
                text:
                  chosenMode === 'translate'
                    ? `同時音声翻訳が接続されました（出力言語: ${translateLang.toUpperCase()}）。話しかけてください。`
                    : '音声対話検索が接続されました。調べたいテーマを話しかけてください。',
              },
            ]);
          } else if (msg.type === 'audio' && msg.audio) {
            playPcmChunk(msg.audio);
          } else if (msg.type === 'interrupted') {
            clearScheduledAudio();
          } else if (msg.type === 'status') {
            setAiBusy(Boolean(msg.busy));
          } else if (msg.type === 'input_transcript' && msg.text) {
            setTranscripts((prev) => [
              ...prev,
              { id: `u-${Date.now()}-${Math.random()}`, speaker: 'user', text: msg.text },
            ]);
          } else if (msg.type === 'output_transcript' && msg.text) {
            setTranscripts((prev) => [
              ...prev,
              { id: `a-${Date.now()}-${Math.random()}`, speaker: 'ai', text: msg.text },
            ]);
          } else if (msg.type === 'search_command' && msg.query) {
            setTranscripts((prev) => [
              ...prev,
              {
                id: `s-${Date.now()}`,
                speaker: 'system',
                text: `検索を実行中: 「${msg.query}」`,
              },
            ]);
            onTriggerSearch(msg.query);
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message || 'セッションエラーが発生しました。');
            setStatus('error');
          }
        } catch {}
      };

      ws.onerror = () => {
        setErrorMsg('WebSocket接続に失敗しました。マイク権限とサーバー状態を確認してください。');
        setStatus('error');
      };

      ws.onclose = () => {
        setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
      };
    } catch (err: any) {
      setErrorMsg(err?.message || 'マイクへのアクセスが許可されていません。');
      setStatus('error');
    }
  };

  const handleSendTextToVoice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ text: textInput.trim() }));
    setTranscripts((prev) => [
      ...prev,
      { id: `ut-${Date.now()}`, speaker: 'user', text: textInput.trim() },
    ]);
    setTextInput('');
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            {mode === 'translate' ? (
              <Languages className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
            ) : (
              <Mic className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
            )}
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {mode === 'translate'
                  ? 'リアルタイム音声通訳（Live Translate）'
                  : '音声対話検索（Live Voice Search）'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {mode === 'translate'
                  ? '話した内容をリアルタイムで選択言語へ音声翻訳します'
                  : '自然な会話で質問し、そのままWeb検索結果画面を操作できます'}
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

        {/* Mode Switcher + Language */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-3">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                stopSession();
                setMode('voice');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'voice'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              音声対話検索
            </button>
            <button
              type="button"
              onClick={() => {
                stopSession();
                setMode('translate');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'translate'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              リアルタイム音声翻訳
            </button>
          </div>

          {mode === 'translate' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">翻訳先:</span>
              <select
                value={translateLang}
                onChange={(e) => {
                  const next = e.target.value as SupportedLanguageCode;
                  setTranslateLang(next);
                  if (status === 'active') {
                    stopSession();
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel} ({l.label})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Transcript Log */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 min-h-[240px] bg-slate-50/50 dark:bg-slate-950/40">
          {transcripts.length === 0 && status === 'idle' && (
            <div className="h-full flex flex-col items-center justify-center text-center py-8 space-y-2 text-slate-500 dark:text-slate-400">
              <Volume2 className="w-8 h-8 text-cyan-600 dark:text-cyan-400 opacity-80" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                下の「マイクを開始」ボタンからリアルタイム音声セッションを開始できます
              </p>
              <p className="text-xs max-w-md">
                {mode === 'translate'
                  ? '70言語以上に対応した超低遅延の音声同時通訳を行います。'
                  : '例:「RustとGoの違いを教えて。画面でも検索して！」と話しかけてみてください。'}
              </p>
            </div>
          )}

          {transcripts.map((t) => (
            <div
              key={t.id}
              className={`flex ${
                t.speaker === 'user'
                  ? 'justify-end'
                  : t.speaker === 'system'
                  ? 'justify-center'
                  : 'justify-start'
              }`}
            >
              {t.speaker === 'system' ? (
                <span className="text-xs px-3 py-1 rounded-lg bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5" />
                  {t.text}
                </span>
              ) : (
                <div
                  className={`max-w-[82%] px-3.5 py-2 rounded-xl text-xs sm:text-sm leading-relaxed ${
                    t.speaker === 'user'
                      ? 'bg-cyan-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.text}
                </div>
              )}
            </div>
          ))}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          {mode === 'voice' && status === 'active' && (
            <form onSubmit={handleSendTextToVoice} className="flex items-center gap-2">
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="音声の代わりにテキストでも話しかけられます..."
                className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                disabled={!textInput.trim()}
                className="p-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {status === 'connecting' && 'マイクとLive APIに接続中...'}
              {status === 'active' && (aiBusy ? 'AIが応答中...' : '音声入力を受信中（話しかけてください）')}
              {status === 'idle' && '待機中'}
              {status === 'error' && '接続エラー'}
            </div>

            {status === 'active' || status === 'connecting' ? (
              <button
                type="button"
                onClick={stopSession}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors"
              >
                <MicOff className="w-4 h-4" />
                <span>セッション停止</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => startSession(mode)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition-colors"
              >
                <Mic className="w-4 h-4" />
                <span>マイクを開始</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
