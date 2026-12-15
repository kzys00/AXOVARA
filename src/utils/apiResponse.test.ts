import assert from 'node:assert/strict';
import test from 'node:test';
import { extractApiErrorMessage, parseJsonApiResponse } from './apiResponse.ts';

test('parseJsonApiResponse parses valid 200 JSON responses', async () => {
  const res = new Response(JSON.stringify({ ok: true, count: 3 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await parseJsonApiResponse<{ ok: boolean; count: number }>(res, 'fallback');
  assert.deepEqual(data, { ok: true, count: 3 });
});

test('extractApiErrorMessage converts plain-text Vercel 404 into actionable Japanese message', async () => {
  const res = new Response('The page could not be found\n\nNOT_FOUND', { status: 404 });
  const msg = await extractApiErrorMessage(res, '確認質問の生成に失敗しました。');
  assert.match(msg, /404/);
  assert.doesNotMatch(msg, /Unexpected token/);
});

test('parseJsonApiResponse turns JSON error payload message into Error', async () => {
  const res = new Response(JSON.stringify({ error: 'Gemini API key is not configured on the server.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
  await assert.rejects(
    () => parseJsonApiResponse(res, 'fallback'),
    /Gemini API key is not configured/
  );
});

test('parseJsonApiResponse catches 200 HTML SPA fallback cleanly instead of throwing SyntaxError', async () => {
  const res = new Response('<!DOCTYPE html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => parseJsonApiResponse(res, '質問生成失敗'),
    /Webページ\(HTML\/404\)が返されました/
  );
});
