import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractDomain, isGoogleSearchOrRedirectUrl, isSafeExternalUrl } from './linkUtils.ts';

describe('link utilities', () => {
  it('rejects private/internal URLs and accepts valid public HTTPS URLs', () => {
    assert.equal(isSafeExternalUrl('https://qiita.com/articles/123'), true);
    assert.equal(isSafeExternalUrl('http://localhost:3000/test'), false);
    assert.equal(isSafeExternalUrl('http://127.0.0.1/admin'), false);
    assert.equal(isSafeExternalUrl('http://169.254.169.254/latest'), false);
    assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  });

  it('detects Google search result pages and opaque redirect wrappers', () => {
    assert.equal(isGoogleSearchOrRedirectUrl('https://www.google.com/search?q=rust'), true);
    assert.equal(isGoogleSearchOrRedirectUrl('https://news.google.com/rss/articles/CBMi...'), true);
    assert.equal(isGoogleSearchOrRedirectUrl('https://vertexaisearch.cloud.google.com/grounding-api-redirect/xyz'), true);
    assert.equal(isGoogleSearchOrRedirectUrl('https://ja.wikipedia.org/wiki/Rust'), false);
    assert.equal(isGoogleSearchOrRedirectUrl('https://zenn.dev/topics/ai'), false);
  });

  it('extracts clean host domains without www prefix', () => {
    assert.equal(extractDomain('https://www.nature.com/articles/s41586'), 'nature.com');
    assert.equal(extractDomain('not-a-url'), 'web');
  });
});
