export interface SseFrame {
  event: string;
  data: any;
}

/**
 * Parses SSE frames cleanly from a buffer, handling `\r\n\r\n` or `\n\n` delimiters
 * and multi-line `data:` blocks.
 */
export function parseSseFrames(
  chunkText: string,
  flushAll: boolean = false
): { frames: SseFrame[]; remainder: string } {
  const normalized = chunkText.replace(/\r\n/g, '\n');
  const rawBlocks = normalized.split('\n\n');
  const remainder = flushAll ? '' : rawBlocks.pop() || '';
  const frames: SseFrame[] = [];

  for (const block of rawBlocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of trimmed.split('\n')) {
      if (line.startsWith(':')) continue; // SSE comment/heartbeat
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) continue;
    const rawJson = dataLines.join('\n');
    try {
      const parsed = JSON.parse(rawJson);
      frames.push({ event: eventName, data: parsed });
    } catch {
      // Ignore malformed/incomplete SSE payload rather than crashing entire stream
    }
  }

  return { frames, remainder };
}

/**
 * Reads an SSE ReadableStream to completion, flushing any trailing frame at EOF.
 */
export async function consumeSseStream(
  body: ReadableStream<Uint8Array>,
  onFrame: (frame: SseFrame) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { frames, remainder } = parseSseFrames(buffer, false);
      buffer = remainder;
      for (const frame of frames) {
        onFrame(frame);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const { frames } = parseSseFrames(buffer, true);
      for (const frame of frames) {
        onFrame(frame);
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}
