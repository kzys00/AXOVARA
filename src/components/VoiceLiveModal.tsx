import React, { useEffect, useRef, useState } from 'react';
import { SupportedLanguageCode } from '../types/search';
import { SUPPORTED_LANGUAGES } from '../utils/i18n';
import {
  base64PcmToFloat32,
  createResumedAudioContext,
  downsampleFloat32,
  finalizeLatestTranscript,
  mergeStreamingTranscript,
  pcmFloat32ToBase64,
  VoiceTranscriptEntry,
} from '../utils/audioUtils';
import {
  ArrowRight,
  Languages,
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
  const [transcripts, setTranscripts] = useState<VoiceTranscriptEntry[]>([]);
  const [textInput, setTextInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [pendingSearchQuery, setPendingSearchQuery] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const wsReadyRef = useRef(false);
  const sessionTokenRef = useRef(0);
  const searchRedirectTimerRef = useRef<number | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const zeroGainRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcripts, errorMsg]);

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

  const cleanupMediaAndSocket = (closeSocket: boolean = true) => {
    if (searchRedirectTimerRef.current !== null) {
      window.clearTimeout(searchRedirectTimerRef.current);
      searchRedirectTimerRef.current = null;
    }
    wsReadyRef.current = false;
    clearScheduledAudio();

    try {
      processorRef.current?.disconnect();
    } catch {}
    processorRef.current = null;

    try {
      zeroGainRef.current?.disconnect();
    } catch {}
    zeroGainRef.current = null;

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
    if (closeSocket && wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setAiBusy(false);
  };

  const stopSession = () => {
    sessionTokenRef.current += 1;
    cleanupMediaAndSocket(true);
    setPendingSearchQuery(null);
    setStatus('idle');
  };

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setTranslateLang(targetLanguage === 'ja' ? 'en' : targetLanguage);
      setErrorMsg(null);
    } else {
      stopSession();
    }
    return () => {
      stopSession();
    };
  }, [isOpen, initialMode, targetLanguage]);

  const playPcmChunk = (base64: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const samples = base64PcmToFloat32(base64);
    if (!samples.length) return;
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

  const startSession = async (
    chosenMode: 'voice' | 'translate',
    chosenLangOverride?: SupportedLanguageCode
  ) => {
    const token = ++sessionTokenRef.current;
    cleanupMediaAndSocket(true);
    setStatus('connecting');
    setErrorMsg(null);
    setPendingSearchQuery(null);
    setTranscripts([]);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('このブラウザ環境ではマイク入力（MediaDevices）が利用できません。');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (token !== sessionTokenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const inputCtx = await createResumedAudioContext(16000);
      const outputCtx = await createResumedAudioContext(24000);
      if (token !== sessionTokenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        inputCtx.close().catch(() => {});
        outputCtx.close().catch(() => {});
        return;
      }
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const path = chosenMode === 'translate' ? '/ws/live-translate' : '/ws/live-voice';
      const activeLang = chosenLangOverride || translateLang;
      const langParam = chosenMode === 'translate' ? activeLang : targetLanguage;
      const ws = new WebSocket(
        `${proto}//${window.location.host}${path}?lang=${encodeURIComponent(langParam)}`
      );
      wsRef.current = ws;

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      const zeroGain = inputCtx.createGain();
      zeroGain.gain.value = 0;

      processorRef.current = processor;
      zeroGainRef.current = zeroGain;

      processor.onaudioprocess = (ev) => {
        if (
          token !== sessionTokenRef.current ||
          !wsReadyRef.current ||
          ws.readyState !== WebSocket.OPEN
        ) {
          return;
        }
        const rawFloat = ev.inputBuffer.getChannelData(0);
        const downsampled = downsampleFloat32(rawFloat, inputCtx.sampleRate, 16000);
        if (!downsampled.length) return;
        const b64 = pcmFloat32ToBase64(downsampled);
        ws.send(JSON.stringify({ audio: b64 }));
      };

      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(inputCtx.destination);

      ws.onmessage = (event) => {
        if (token !== sessionTokenRef.current) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ready') {
            wsReadyRef.current = true;
            setStatus('active');
            setTranscripts([
              {
                id: `sys-${Date.now()}`,
                speaker: 'system',
                text:
                  chosenMode === 'translate'
                    ? `同時音声翻訳が接続されました（出力言語: ${activeLang.toUpperCase()}）。話しかけてください。`
                    : '音声対話検索が接続されました。調べたいテーマを話しかけてください。',
              },
            ]);
          } else if (msg.type === 'audio' && msg.audio) {
            playPcmChunk(msg.audio);
          } else if (msg.type === 'interrupted') {
            clearScheduledAudio();
            setTranscripts((prev) => finalizeLatestTranscript(prev));
          } else if (msg.type === 'turn_complete') {
            setTranscripts((prev) => finalizeLatestTranscript(prev));
          } else if (msg.type === 'status') {
            setAiBusy(Boolean(msg.busy));
          } else if (msg.type === 'input_transcript' && msg.text) {
            setTranscripts((prev) => mergeStreamingTranscript(prev, 'user', String(msg.text)));
          } else if (msg.type === 'output_transcript' && msg.text) {
            setTranscripts((prev) => mergeStreamingTranscript(prev, 'ai', String(msg.text)));
          } else if (msg.type === 'search_command' && msg.query) {
            const nextQuery = String(msg.query).trim();
            if (!nextQuery) return;
            setPendingSearchQuery(nextQuery);
            setTranscripts((prev) => [
              ...finalizeLatestTranscript(prev),
              {
                id: `s-${Date.now()}`,
                speaker: 'system',
                text: `検索を実行中: 「${nextQuery}」`,
              },
            ]);
            if (searchRedirectTimerRef.current !== null) {
              window.clearTimeout(searchRedirectTimerRef.current);
            }
            // Give the Live voice response ~1.1s so audio confirmation finishes gracefully
            searchRedirectTimerRef.current = window.setTimeout(() => {
              if (token === sessionTokenRef.current) {
                onTriggerSearch(nextQuery);
              }
            }, 1100);
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message || 'セッションエラーが発生しました。');
            setStatus('error');
            cleanupMediaAndSocket(false);
          } else if (msg.type === 'closed') {
            cleanupMediaAndSocket(false);
            setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
          }
        } catch {}
      };

      ws.onerror = () => {
        if (token !== sessionTokenRef.current) return;
        setErrorMsg('WebSocket接続に失敗しました。マイク権限とサーバー状態を確認してください。');
        setStatus('error');
        cleanupMediaAndSocket(false);
      };

      ws.onclose = () => {
        if (token !== sessionTokenRef.current) return;
        cleanupMediaAndSocket(false);
        setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
      };
    } catch (err: any) {
      if (token !== sessionTokenRef.current) return;
      cleanupMediaAndSocket(true);
      setErrorMsg(err?.message || 'マイクへのアクセスが許可されていません。');
      setStatus('error');
    }
  };

  const handleSendTextToVoice = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || !wsRef.current || !wsReadyRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    wsRef.current.send(JSON.stringify({ text: trimmed }));
    setTranscripts((prev) => [
      ...finalizeLatestTranscript(prev),
      { id: `ut-${Date.now()}`, speaker: 'user', text: trimmed, finalized: true },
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
                  : '自然な会話で質問し、そのまま調査フローへ進むことができます'}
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
                  if (status === 'active' || status === 'connecting') {
                    startSession('translate', next);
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
                  : '例:「量子コンピュータの最新動向を調べて」と話しかけてみてください。'}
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
                  <span>{t.text}</span>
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

          {pendingSearchQuery && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => onTriggerSearch(pendingSearchQuery)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition-colors"
              >
                <span>「{pendingSearchQuery}」の調査画面へ進む</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}
          <div ref={logEndRef} />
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
