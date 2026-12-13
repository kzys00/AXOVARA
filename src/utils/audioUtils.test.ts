import test from 'node:test';
import assert from 'node:assert/strict';
import {
  downsampleFloat32,
  finalizeLatestTranscript,
  mergeStreamingTranscript,
  VoiceTranscriptEntry,
} from './audioUtils.ts';

test('downsampleFloat32 keeps exact length when sample rates match', () => {
  const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
  const out = downsampleFloat32(input, 16000, 16000);
  assert.equal(out.length, 4);
  assert.deepEqual(Array.from(out), Array.from(input));
});

test('downsampleFloat32 downsamples 48kHz to 16kHz cleanly (3:1)', () => {
  const input = new Float32Array([0.3, 0.3, 0.3, 0.6, 0.6, 0.6, -0.3, -0.3, -0.3]);
  const out = downsampleFloat32(input, 48000, 16000);
  assert.equal(out.length, 3);
  assert.ok(Math.abs(out[0] - 0.3) < 1e-5);
  assert.ok(Math.abs(out[1] - 0.6) < 1e-5);
  assert.ok(Math.abs(out[2] - -0.3) < 1e-5);
});

test('mergeStreamingTranscript merges same speaker deltas until finalized', () => {
  let list: VoiceTranscriptEntry[] = [];
  list = mergeStreamingTranscript(list, 'ai', 'Hello', () => 'a1');
  list = mergeStreamingTranscript(list, 'ai', 'world', () => 'a2');
  assert.equal(list.length, 1);
  assert.equal(list[0].text, 'Hello world');

  list = finalizeLatestTranscript(list);
  list = mergeStreamingTranscript(list, 'ai', 'Next turn', () => 'a3');
  assert.equal(list.length, 2);
  assert.equal(list[1].text, 'Next turn');

  list = mergeStreamingTranscript(list, 'user', 'Type', () => 'u1');
  list = mergeStreamingTranscript(list, 'user', 'Script', () => 'u2');
  assert.equal(list.length, 3);
  assert.equal(list[2].text, 'Type Script');
});
