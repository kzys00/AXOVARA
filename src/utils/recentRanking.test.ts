import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHourlyRankingFromBuffer,
  mergeAndRankPersonalSearches,
  parseRecentCookiePayload,
  sanitizeRecentEntryId,
  serializeRecentCookiePayload,
  upsertPersonalSearchList,
  upsertPoolBufferEntries,
} from './recentRanking';

test('sanitizeRecentEntryId produces Firestore-safe alphanumeric/underscore IDs deterministically', () => {
  const id1 = sanitizeRecentEntryId('量子コンピュータ 入門', 'rec');
  const id2 = sanitizeRecentEntryId('  量子コンピュータ   入門 ', 'rec');
  assert.equal(id1, id2);
  assert.match(id1, /^[a-zA-Z0-9_-]{1,64}$/);
});

test('upsertPoolBufferEntries accumulates hits and buildHourlyRankingFromBuffer ranks highest counts first', () => {
  let buffer = upsertPoolBufferEntries([], { query: '光合成', category: '科学', mode: 'research', searchedAtMs: 1000 });
  buffer = upsertPoolBufferEntries(buffer, { query: '量子力学', category: '物理', mode: 'research', searchedAtMs: 2000 });
  buffer = upsertPoolBufferEntries(buffer, { query: '量子力学', category: '物理', mode: 'pictures', searchedAtMs: 3000 });

  assert.equal(buffer.length, 2);
  assert.equal(buffer[0].query, '量子力学');
  assert.equal(buffer[0].count, 2);

  const ranked = buildHourlyRankingFromBuffer(buffer, [], 10);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].query, '量子力学');
  assert.equal(ranked[0].hitCount, 2);
  assert.equal(ranked[1].query, '光合成');
});

test('cookie serialization round-trips safely within 4KB browser cookie limits', () => {
  let list = upsertPersonalSearchList([], { query: '富士山 絶景', mode: 'pictures' });
  list = upsertPersonalSearchList(list, { query: 'RAGアーキテクチャ', mode: 'research', pinned: true });
  list = upsertPersonalSearchList(list, { query: 'RAGアーキテクチャ', mode: 'research' });

  const encoded = serializeRecentCookiePayload(list);
  assert.ok(encoded.length <= 3200);

  const parsed = parseRecentCookiePayload(encoded);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].query, 'RAGアーキテクチャ');
  assert.equal(parsed[0].hitCount, 2);
  assert.equal(parsed[0].pinned, true);
});

test('mergeAndRankPersonalSearches merges cookie and cloud searches preserving pins and higher hit counts', () => {
  const cookie = upsertPersonalSearchList([], { query: 'AIエージェント', mode: 'research' });
  const cloud = [
    {
      id: 'me_cloud1',
      query: 'AIエージェント',
      category: 'AI',
      searchedAt: '2026-12-16T01:00:00.000Z',
      hitCount: 5,
      summaryHint: 'Synced from mobile',
      mode: 'research' as const,
      pinned: true,
    },
    {
      id: 'me_cloud2',
      query: 'TypeScript 7',
      category: 'Dev',
      searchedAt: '2026-12-16T02:00:00.000Z',
      hitCount: 2,
      summaryHint: 'Synced from desktop',
      mode: 'sites' as const,
      pinned: false,
    },
  ];

  const merged = mergeAndRankPersonalSearches(cookie, cloud);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].query, 'AIエージェント');
  assert.equal(merged[0].hitCount, 5);
  assert.equal(merged[0].pinned, true);
});
