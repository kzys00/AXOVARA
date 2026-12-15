import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  FileAudio,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Microscope,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AppMode,
  AttachedFileItem,
  RecentSearchEntry,
  SupportedLanguageCode,
} from '../types/search';
import { getUiText } from '../utils/i18n';
import { APP_MODE_CONFIG } from '../utils/modeConfig';
import { AxovaraLogoSwitcher } from './AxovaraLogoSwitcher';
import { analyzeUploadedDocument, transcribeAudioFile } from '../utils/geminiClient';
import {
  createResumedAudioContext,
  downsampleFloat32,
  pcmFloat32ToBase64,
} from '../utils/audioUtils';

interface HomeHeroProps {
  appMode: AppMode;
  modeDirection: 1 | -1;
  onStepMode: (step: 1 | -1) => void;
  onSelectMode: (mode: AppMode) => void;
  query: string;
  onQueryChange: (q: string) => void;
  targetLanguage: SupportedLanguageCode;
  attachedFiles: AttachedFileItem[];
  onAddAttachedFile: (file: AttachedFileItem) => void;
  onRemoveAttachedFile: (id: string) => void;
  onClearAttachedFiles: () => void;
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

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.webm', '.m4a', '.ogg', '.aac', '.flac'];

const HERO_LOCAL_STRINGS: Record<
  SupportedLanguageCode,
  {
    locale: string;
    clearInput: string;
    locationTitle: string;
    listeningPrefix: string;
    recordingHint: string;
    transcribingAudio: string;
    noSummaryAvailable: string;
    refreshNow: string;
    filesCountSuffix: string;
    micUnavailable: string;
    micPermissionDenied: string;
    transcribeFailed: string;
    liveTranscribeFailed: string;
    fileAnalyzeFailed: string;
  }
> = {
  ja: {
    locale: 'ja-JP',
    clearInput: '入力内容を消去',
    locationTitle: '地図・周辺情報調査に現在地を利用',
    listeningPrefix: '聞き取り中:',
    recordingHint: '録音中...（「文字起こし停止」で自動変換します）',
    transcribingAudio: '録音音声を文字起こし中...',
    noSummaryAvailable: '内容の要約データはありません。',
    refreshNow: '今すぐ更新',
    filesCountSuffix: '件',
    micUnavailable: 'このブラウザ環境ではマイク入力が利用できません。',
    micPermissionDenied: 'マイクの使用が許可されていません。',
    transcribeFailed: '音声の文字起こしに失敗しました。',
    liveTranscribeFailed: 'リアルタイム文字起こしに失敗しました。',
    fileAnalyzeFailed: 'アップロードファイルの解析に失敗しました。',
  },
  en: {
    locale: 'en-US',
    clearInput: 'Clear input',
    locationTitle: 'Use current location for maps & local research',
    listeningPrefix: 'Listening:',
    recordingHint: 'Recording... (Click "Stop Dictation" to transcribe)',
    transcribingAudio: 'Transcribing recorded audio...',
    noSummaryAvailable: 'No summary preview available.',
    refreshNow: 'Refresh now',
    filesCountSuffix: '',
    micUnavailable: 'Microphone input is unavailable in this browser.',
    micPermissionDenied: 'Microphone permission was denied.',
    transcribeFailed: 'Audio transcription failed.',
    liveTranscribeFailed: 'Live transcription failed.',
    fileAnalyzeFailed: 'Failed to analyze uploaded file.',
  },
  zh: {
    locale: 'zh-CN',
    clearInput: '清除输入',
    locationTitle: '使用当前位置进行地图与本地调研',
    listeningPrefix: '正在聆听:',
    recordingHint: '正在录音...（点击“停止录音”自动转写）',
    transcribingAudio: '正在转写录音...',
    noSummaryAvailable: '暂无内容摘要。',
    refreshNow: '立即更新',
    filesCountSuffix: '个',
    micUnavailable: '当前浏览器不支持麦克风输入。',
    micPermissionDenied: '未授予麦克风权限。',
    transcribeFailed: '音频转写失败。',
    liveTranscribeFailed: '实时转写失败。',
    fileAnalyzeFailed: '上传文件解析失败。',
  },
  ko: {
    locale: 'ko-KR',
    clearInput: '입력 지우기',
    locationTitle: '지도 및 주변 정보 조사에 현재 위치 사용',
    listeningPrefix: '듣는 중:',
    recordingHint: '녹음 중... ("녹음 중지"를 누르면 자동 변환됩니다)',
    transcribingAudio: '녹음 음성을 텍스트로 변환 중...',
    noSummaryAvailable: '요약 데이터가 없습니다.',
    refreshNow: '지금 새로고침',
    filesCountSuffix: '개',
    micUnavailable: '이 브라우저에서는 마이크 입력을 사용할 수 없습니다.',
    micPermissionDenied: '마이크 사용 권한이 허용되지 않았습니다.',
    transcribeFailed: '음성 변환에 실패했습니다.',
    liveTranscribeFailed: '실시간 음성 변환에 실패했습니다.',
    fileAnalyzeFailed: '업로드한 파일 분석에 실패했습니다.',
  },
  es: {
    locale: 'es-ES',
    clearInput: 'Borrar texto',
    locationTitle: 'Usar ubicación actual para mapas e info local',
    listeningPrefix: 'Escuchando:',
    recordingHint: 'Grabando... (Pulsa "Detener voz" para transcribir)',
    transcribingAudio: 'Transcribiendo audio...',
    noSummaryAvailable: 'Sin resumen disponible.',
    refreshNow: 'Actualizar ahora',
    filesCountSuffix: '',
    micUnavailable: 'El micrófono no está disponible en este navegador.',
    micPermissionDenied: 'Permiso de micrófono denegado.',
    transcribeFailed: 'Error al transcribir audio.',
    liveTranscribeFailed: 'Error en transcripción en vivo.',
    fileAnalyzeFailed: 'Error al analizar el archivo.',
  },
  fr: {
    locale: 'fr-FR',
    clearInput: 'Effacer',
    locationTitle: 'Utiliser la position actuelle pour les cartes',
    listeningPrefix: 'Écoute :',
    recordingHint: 'Enregistrement... (Cliquez sur "Arrêter" pour transcrire)',
    transcribingAudio: 'Transcription en cours...',
    noSummaryAvailable: 'Aucun aperçu disponible.',
    refreshNow: 'Actualiser',
    filesCountSuffix: '',
    micUnavailable: 'Le microphone n’est pas disponible dans ce navigateur.',
    micPermissionDenied: 'Autorisation du microphone refusée.',
    transcribeFailed: 'Échec de la transcription audio.',
    liveTranscribeFailed: 'Échec de la transcription en direct.',
    fileAnalyzeFailed: 'Échec de l’analyse du fichier.',
  },
  de: {
    locale: 'de-DE',
    clearInput: 'Eingabe löschen',
    locationTitle: 'Aktuellen Standort für Karten nutzen',
    listeningPrefix: 'Hört zu:',
    recordingHint: 'Aufnahme... (Klicken Sie "Stoppen" zur Transkription)',
    transcribingAudio: 'Audio wird transkribiert...',
    noSummaryAvailable: 'Keine Zusammenfassung verfügbar.',
    refreshNow: 'Jetzt aktualisieren',
    filesCountSuffix: '',
    micUnavailable: 'Mikrofon wird in diesem Browser nicht unterstützt.',
    micPermissionDenied: 'Mikrofonberechtigung verweigert.',
    transcribeFailed: 'Audiotranskription fehlgeschlagen.',
    liveTranscribeFailed: 'Live-Transkription fehlgeschlagen.',
    fileAnalyzeFailed: 'Dateianalyse fehlgeschlagen.',
  },
};

export const HomeHero: React.FC<HomeHeroProps> = ({
  appMode,
  modeDirection,
  onStepMode,
  onSelectMode,
  query,
  onQueryChange,
  targetLanguage,
  attachedFiles,
  onAddAttachedFile,
  onRemoveAttachedFile,
  onClearAttachedFiles,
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
  const heroTxt = HERO_LOCAL_STRINGS[targetLanguage] || HERO_LOCAL_STRINGS.ja;
  const modeCfg = APP_MODE_CONFIG[appMode];
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [expandedFileId, setExpandedFileId] = useState<string | null>(null);

  // Live microphone transcription state (/ws/live-transcribe)
  const [isRecording, setIsRecording] = useState(false);
  const [isHttpFallbackRecording, setIsHttpFallbackRecording] = useState(false);
  const [isTranscribingFallback, setIsTranscribingFallback] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const wsReadyRef = useRef(false);
  const transcribeTokenRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const zeroGainRef = useRef<GainNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const latestQueryRef = useRef(query);
  latestQueryRef.current = query;
  const latestInterimRef = useRef(interimTranscript);
  latestInterimRef.current = interimTranscript;

  const cleanupTranscribeMedia = (closeSocket: boolean = true) => {
    wsReadyRef.current = false;
    try {
      processorRef.current?.disconnect();
    } catch {}
    processorRef.current = null;

    try {
      zeroGainRef.current?.disconnect();
    } catch {}
    zeroGainRef.current = null;

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    recordedChunksRef.current = [];

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (closeSocket && wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setIsHttpFallbackRecording(false);
    setIsRecording(false);
  };

  const commitPendingInterim = (): string => {
    const pending = latestInterimRef.current.trim();
    const base = latestQueryRef.current.trim();
    if (!pending) return base;
    const merged = base ? `${base} ${pending}` : pending;
    onQueryChange(merged);
    setInterimTranscript('');
    return merged;
  };

  const finalizeHttpFallbackRecording = async (): Promise<string> => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      cleanupTranscribeMedia(true);
      return latestQueryRef.current.trim();
    }

    setIsTranscribingFallback(true);
    setInterimTranscript(heroTxt.transcribingAudio);

    return new Promise((resolve) => {
      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        recordedChunksRef.current = [];
        mediaRecorderRef.current = null;
        cleanupTranscribeMedia(true);

        if (blob.size < 256) {
          setInterimTranscript('');
          setIsTranscribingFallback(false);
          resolve(latestQueryRef.current.trim());
          return;
        }

        try {
          const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm';
          const file = new File([blob], `voice-input.${ext}`, { type: mimeType });
          const res = await transcribeAudioFile(file, targetLanguage);
          const added = (res.transcript || '').trim();
          const base = latestQueryRef.current.trim();
          const merged = added ? (base ? `${base} ${added}` : added) : base;
          if (added) {
            onQueryChange(merged);
          }
          setInterimTranscript('');
          resolve(merged);
        } catch (err: any) {
          setMicError(err?.message || heroTxt.transcribeFailed);
          setInterimTranscript('');
          resolve(latestQueryRef.current.trim());
        } finally {
          setIsTranscribingFallback(false);
        }
      };

      try {
        recorder.stop();
      } catch {
        cleanupTranscribeMedia(true);
        setInterimTranscript('');
        setIsTranscribingFallback(false);
        resolve(latestQueryRef.current.trim());
      }
    });
  };

  const stopLiveTranscribe = async (commitPending: boolean = true) => {
    transcribeTokenRef.current += 1;
    if (isHttpFallbackRecording && mediaRecorderRef.current) {
      if (commitPending) {
        await finalizeHttpFallbackRecording();
      } else {
        setInterimTranscript('');
        cleanupTranscribeMedia(true);
      }
      return;
    }
    if (commitPending) {
      commitPendingInterim();
    } else {
      setInterimTranscript('');
    }
    cleanupTranscribeMedia(true);
  };

  useEffect(() => {
    return () => {
      transcribeTokenRef.current += 1;
      cleanupTranscribeMedia(true);
    };
  }, []);

  const toggleLiveTranscribe = async () => {
    if (isRecording) {
      stopLiveTranscribe(true);
      return;
    }
    const token = ++transcribeTokenRef.current;
    cleanupTranscribeMedia(true);
    setMicError(null);
    setInterimTranscript('');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(heroTxt.micUnavailable);
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (token !== transcribeTokenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const audioCtx = await createResumedAudioContext(16000);
      if (token !== transcribeTokenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        audioCtx.close().catch(() => {});
        return;
      }
      audioCtxRef.current = audioCtx;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${proto}//${window.location.host}/ws/live-transcribe?lang=${encodeURIComponent(targetLanguage)}`
      );
      wsRef.current = ws;

      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const zeroGain = audioCtx.createGain();
      zeroGain.gain.value = 0;

      processorRef.current = processor;
      zeroGainRef.current = zeroGain;

      processor.onaudioprocess = (ev) => {
        if (
          token !== transcribeTokenRef.current ||
          !wsReadyRef.current ||
          ws.readyState !== WebSocket.OPEN
        ) {
          return;
        }
        const downsampled = downsampleFloat32(
          ev.inputBuffer.getChannelData(0),
          audioCtx.sampleRate,
          16000
        );
        if (!downsampled.length) return;
        ws.send(JSON.stringify({ audio: pcmFloat32ToBase64(downsampled) }));
      };

      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(audioCtx.destination);

      ws.onmessage = (event) => {
        if (token !== transcribeTokenRef.current) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ready') {
            wsReadyRef.current = true;
            setIsRecording(true);
          } else if (msg.type === 'interim_transcript' && msg.text) {
            setInterimTranscript(String(msg.text));
          } else if (msg.type === 'transcript' && msg.text) {
            const added = String(msg.text).trim();
            if (added) {
              const prev = latestQueryRef.current.trim();
              onQueryChange(prev ? `${prev} ${added}` : added);
            }
            setInterimTranscript('');
          } else if (msg.type === 'error') {
            setMicError(msg.message || heroTxt.liveTranscribeFailed);
            stopLiveTranscribe(false);
          } else if (msg.type === 'closed') {
            cleanupTranscribeMedia(false);
          }
        } catch {}
      };

      const startHttpRecorderFallback = () => {
        if (token !== transcribeTokenRef.current || !streamRef.current) return false;
        if (typeof MediaRecorder === 'undefined') return false;
        try {
          processorRef.current?.disconnect();
        } catch {}
        processorRef.current = null;
        try {
          zeroGainRef.current?.disconnect();
        } catch {}
        zeroGainRef.current = null;
        if (audioCtxRef.current) {
          audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
        }
        try {
          const recorder = new MediaRecorder(streamRef.current);
          recordedChunksRef.current = [];
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              recordedChunksRef.current.push(ev.data);
            }
          };
          recorder.start(250);
          mediaRecorderRef.current = recorder;
          setIsHttpFallbackRecording(true);
          setIsRecording(true);
          setInterimTranscript(heroTxt.recordingHint);
          return true;
        } catch {
          return false;
        }
      };

      let fallbackActivated = false;

      ws.onerror = () => {
        if (token !== transcribeTokenRef.current) return;
        if (!wsReadyRef.current && !fallbackActivated) {
          fallbackActivated = startHttpRecorderFallback();
          if (fallbackActivated) return;
        }
        setMicError(heroTxt.liveTranscribeFailed);
        cleanupTranscribeMedia(false);
      };

      ws.onclose = () => {
        if (token !== transcribeTokenRef.current || fallbackActivated) return;
        if (!wsReadyRef.current) {
          fallbackActivated = startHttpRecorderFallback();
          if (fallbackActivated) return;
        }
        cleanupTranscribeMedia(false);
      };
    } catch (err: any) {
      if (token !== transcribeTokenRef.current) return;
      cleanupTranscribeMedia(true);
      setMicError(err?.message || heroTxt.micPermissionDenied);
    }
  };

  const handleInlineFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = '';
    if (selectedFiles.length === 0) return;

    setIsProcessingFile(true);
    setFileError(null);
    try {
      for (const file of selectedFiles) {
        const lower = file.name.toLowerCase();
        const isAudio =
          file.type.startsWith('audio/') || AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));

        if (isAudio) {
          const res = await transcribeAudioFile(file, targetLanguage);
          const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          onAddAttachedFile({
            id,
            fileName: res.fileName,
            fileContext: res.transcript,
            fileType: 'audio',
            addedAt: Date.now(),
          });
          setExpandedFileId(id);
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
          const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          onAddAttachedFile({
            id,
            fileName: res.fileName,
            fileContext: contextText,
            fileType: 'document',
            addedAt: Date.now(),
          });
          setExpandedFileId(id);
        }
      }
    } catch (err: any) {
      setFileError(err?.message || heroTxt.fileAnalyzeFailed);
    } finally {
      setIsProcessingFile(false);
    }
  };

  const handleSubmitQuery = async () => {
    if (isBusy || isProcessingFile || isTranscribingFallback) return;
    let finalQuery = query.trim();
    if (isRecording) {
      if (isHttpFallbackRecording && mediaRecorderRef.current) {
        transcribeTokenRef.current += 1;
        finalQuery = await finalizeHttpFallbackRecording();
      } else {
        finalQuery = commitPendingInterim();
        await stopLiveTranscribe(false);
      }
    }
    if (finalQuery) {
      onStartFlow(finalQuery);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleSubmitQuery();
    }
  };

  const formatTimeLabel = (iso: string) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString(heroTxt.locale, { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const modeHelperNote = modeCfg.helperNote[targetLanguage] || modeCfg.helperNote.ja;
  const localizedSampleQueries = modeCfg.sampleQueries[targetLanguage] || modeCfg.sampleQueries.ja;

  return (
    <div className="space-y-8 py-4 sm:py-6">
      {/* Centered Brand Hero & Animated Menu Switcher */}
      <div className="flex flex-col items-center text-center space-y-5 pt-2">
        <AxovaraLogoSwitcher
          mode={appMode}
          direction={modeDirection}
          onStepMode={onStepMode}
          onSelectMode={onSelectMode}
          variant="hero"
          betaBadge={ui.betaBadge}
        />

        <div className="min-h-[2.5rem] flex items-center justify-center max-w-2xl px-2">
          <AnimatePresence mode="wait">
            <motion.p
              key={appMode}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed"
            >
              {modeCfg.subtitle[targetLanguage] || modeCfg.subtitle.ja}
            </motion.p>
          </AnimatePresence>
        </div>

        {/* Main Step-1 Search Box (Left File Upload Button + Search Bar + Below File List) */}
        <div className="w-full max-w-2xl space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.mp3,.wav,.webm,.m4a,.ogg"
            onChange={handleInlineFileUpload}
            className="hidden"
          />

          <div
            className={`rounded-2xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 ${modeCfg.focusBorder} shadow-lg shadow-slate-200/60 dark:shadow-slate-950/40 transition-colors overflow-hidden`}
          >
            <div className="relative flex items-center">
              {/* Left-side File Upload Button */}
              <button
                type="button"
                disabled={isProcessingFile}
                onClick={() => fileInputRef.current?.click()}
                aria-label={ui.addFileShort}
                title={ui.uploadFileTooltip}
                className="ml-2.5 p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isProcessingFile ? (
                  <Loader2 className={`w-4 h-4 animate-spin ${modeCfg.accentText}`} />
                ) : (
                  <Plus className={`w-4 h-4 ${modeCfg.accentText}`} />
                )}
              </button>

              <Search className="w-4 h-4 text-slate-400 ml-2.5 shrink-0 pointer-events-none" />

              <input
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={modeCfg.placeholder[targetLanguage] || modeCfg.placeholder.ja}
                className="w-full pl-2.5 pr-36 py-4 bg-transparent text-slate-900 dark:text-slate-100 placeholder-slate-400 text-sm sm:text-base focus:outline-none"
                autoFocus
              />

              <div className="absolute right-2.5 flex items-center gap-1.5">
                {query && (
                  <button
                    type="button"
                    onClick={() => onQueryChange('')}
                    aria-label={heroTxt.clearInput}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    isBusy ||
                    (!query.trim() && !interimTranscript.trim() && !isHttpFallbackRecording) ||
                    isProcessingFile ||
                    isTranscribingFallback
                  }
                  onClick={handleSubmitQuery}
                  className={`px-4 py-2 rounded-xl ${modeCfg.accentBg} ${modeCfg.accentBgHover} text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors cursor-pointer`}
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isBusy
                      ? ui.searching
                      : modeCfg.actionLabel[targetLanguage] || modeCfg.actionLabel.ja}
                  </span>
                </button>
              </div>
            </div>

            {/* Action Strip */}
            <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2 flex-wrap text-xs">
              <div className="flex items-center gap-2 flex-wrap">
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
                    <Mic className={`w-3.5 h-3.5 ${modeCfg.accentText}`} />
                  )}
                  <span>{isRecording ? ui.stopVoiceInput : ui.voiceInput}</span>
                </button>

                {appMode === 'research' && (
                  <button
                    type="button"
                    onClick={onToggleLocation}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium whitespace-nowrap shrink-0 transition-colors ${
                      useLocation
                        ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-500 text-cyan-700 dark:text-cyan-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-cyan-500 text-slate-600 dark:text-slate-400'
                    }`}
                    title={heroTxt.locationTitle}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{useLocation ? locationLabel || ui.locationActive : ui.locationLink}</span>
                  </button>
                )}
              </div>

              <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                {modeHelperNote}
              </span>
            </div>
          </div>

          {/* Live interim speech indicator */}
          {interimTranscript && (
            <div className="text-left px-3.5 py-2 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 text-xs text-cyan-800 dark:text-cyan-200">
              {heroTxt.listeningPrefix} {interimTranscript}
            </div>
          )}

          {/* Attached Files List Directly Below Search Bar */}
          {attachedFiles.length > 0 && (
            <div className="text-left p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <FolderOpen className={`w-4 h-4 ${modeCfg.accentText}`} />
                  <span>
                    {ui.attachedFilesHeading} ({attachedFiles.length}
                    {heroTxt.filesCountSuffix})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessingFile}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{ui.addFileShort}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClearAttachedFiles}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{ui.clearAll}</span>
                  </button>
                </div>
              </div>

              <ul className="space-y-2">
                {attachedFiles.map((file) => {
                  const isExpanded = expandedFileId === file.id;
                  return (
                    <li
                      key={file.id}
                      className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 overflow-hidden"
                    >
                      <div className="px-3 py-2 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedFileId(isExpanded ? null : file.id)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {file.fileType === 'audio' ? (
                            <FileAudio className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          ) : (
                            <FileText className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {file.fileName}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                            <span>{isExpanded ? ui.closeContent : ui.viewContent}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onRemoveAttachedFile(file.id)}
                          aria-label={file.fileName}
                          className="p-1 rounded-md text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="px-3 pb-3 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed max-h-48 overflow-y-auto bg-white/60 dark:bg-slate-900/40">
                          {file.fileContext || heroTxt.noSummaryAvailable}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {(fileError || micError) && (
            <div className="text-left p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {fileError || micError}
            </div>
          )}

          {/* Mode-Specific Sample Queries */}
          <div className="flex items-center justify-center flex-wrap gap-2 text-xs">
            {localizedSampleQueries.map((sq, i) => (
              <button
                key={`${appMode}-${targetLanguage}-${i}`}
                type="button"
                onClick={() => onStartFlow(sq)}
                className="px-3 py-1 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-slate-400 transition-colors cursor-pointer"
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
                    aria-label={heroTxt.refreshNow}
                    className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors"
                    title={heroTxt.refreshNow}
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
            <span>{ui.shortcutVoiceTitle}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {ui.shortcutVoiceDesc}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenResearchModal}
          className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 text-left transition-all space-y-1"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Microscope className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>{ui.shortcutResearchTitle}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {ui.shortcutResearchDesc}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenDocsModal}
          className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-cyan-400 text-left transition-all space-y-1"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>{ui.shortcutDocsTitle}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {ui.shortcutDocsDesc}
          </p>
        </button>
      </div>
    </div>
  );
};
