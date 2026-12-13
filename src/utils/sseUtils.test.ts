import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeSseStream, parseSseFrames } from './sseUtils.ts';

test('parseSseFrames handles CRLF and partial remainder cleanly', () => {
  const chunk = 'event: step\r\ndata: {"id":"plan","status":"done"}\r\n\r\nevent: report\r\ndata: {"report":{"id":"r1"';
  const { frames, remainder } = parseSseFrames(chunk, false);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].event, 'step');
  assert.equal(frames[0].data.id, 'plan');
  assert.ok(remainder.startsWith('event: report'));
});

test('consumeSseStream flushes trailing frame at EOF even without trailing double newline', async () => {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(enc.encode('event: step\ndata: {"id":"1"}\n\n'));
      controller.enqueue(enc.encode('event: report\ndata: {"report":{"ok":true}}'));
      controller.close();
    },
  });

  const events: any[] = [];
  await consumeSseStream(stream, (f) => events.push(f));
  assert.equal(events.length, 2);
  assert.equal(events[0].event, 'step');
  assert.equal(events[1].event, 'report');
  assert.equal(events[1].data.report.ok, true);
});
