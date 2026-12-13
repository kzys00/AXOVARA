export interface VoiceTranscriptEntry {
  id: string;
  speaker: 'user' | 'ai' | 'system';
  text: string;
  finalized?: boolean;
}

/**
 * Downsamples Float32 PCM audio from `inputSampleRate` (e.g. 44100 or 48000 Hz)
 * to `outputSampleRate` (16000 Hz required by Gemini Live API) using box-averaged resampling.
 */
export function downsampleFloat32(
  input: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number = 16000
): Float32Array {
  if (!input.length || inputSampleRate <= 0 || outputSampleRate <= 0) {
    return new Float32Array(0);
  }
  if (inputSampleRate === outputSampleRate) {
    return input;
  }
  const ratio = inputSampleRate / outputSampleRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const result = new Float32Array(outputLength);

  if (ratio > 1) {
    for (let i = 0; i < outputLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j++) {
        sum += input[j];
        count++;
      }
      result[i] = count > 0 ? sum / count : input[Math.min(start, input.length - 1)];
    }
  } else {
    for (let i = 0; i < outputLength; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = input[Math.min(idx, input.length - 1)];
      const s1 = input[Math.min(idx + 1, input.length - 1)];
      result[i] = s0 + (s1 - s0) * frac;
    }
  }
  return result;
}

export function pcmFloat32ToBase64(float32: Float32Array): string {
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

export function base64PcmToFloat32(base64: string): Float32Array {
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

/**
 * Creates and resumes an AudioContext safely across browsers that may reject fixed sampleRates.
 */
export async function createResumedAudioContext(preferredSampleRate?: number): Promise<AudioContext> {
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('このブラウザは Web Audio API に対応していません。');
  }
  let ctx: AudioContext;
  if (preferredSampleRate) {
    try {
      ctx = new AudioCtx({ sampleRate: preferredSampleRate });
    } catch {
      ctx = new AudioCtx();
    }
  } else {
    ctx = new AudioCtx();
  }
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  return ctx;
}

/**
 * Merges consecutive streaming transcript deltas from the same speaker into a single chat bubble
 * until the speaker changes or the bubble is marked finalized.
 */
export function mergeStreamingTranscript(
  prev: VoiceTranscriptEntry[],
  speaker: 'user' | 'ai',
  chunkText: string,
  createId: () => string = () => `${speaker}-${Date.now()}-${Math.random()}`
): VoiceTranscriptEntry[] {
  const clean = chunkText;
  if (!clean || !clean.trim()) return prev;

  const last = prev[prev.length - 1];
  if (last && last.speaker === speaker && !last.finalized) {
    const needsSpace =
      /[A-Za-z0-9]$/.test(last.text) && /^[A-Za-z0-9]/.test(clean);
    const mergedText = `${last.text}${needsSpace ? ' ' : ''}${clean}`;
    return [...prev.slice(0, -1), { ...last, text: mergedText }];
  }
  return [...prev, { id: createId(), speaker, text: clean.trimStart(), finalized: false }];
}

export function finalizeLatestTranscript(prev: VoiceTranscriptEntry[]): VoiceTranscriptEntry[] {
  if (prev.length === 0) return prev;
  const last = prev[prev.length - 1];
  if (last.speaker === 'system' || last.finalized) return prev;
  return [...prev.slice(0, -1), { ...last, finalized: true }];
}
