import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cosineSimilarity, rankBySemanticSimilarity, similarityToPercent } from './similarity.ts';

describe('similarity utilities', () => {
  it('computes exact 1 for identical vectors and 0 for orthogonal vectors', () => {
    assert.ok(Math.abs(cosineSimilarity([1, 2, 3], [1, 2, 3]) - 1) < 1e-6);
    assert.ok(Math.abs(cosineSimilarity([1, 0], [0, 1])) < 1e-6);
    assert.equal(cosineSimilarity([0, 0], [1, 2]), 0);
    assert.equal(cosineSimilarity([1, 2], [1]), 0);
  });

  it('converts similarity to 0..100 percentage safely', () => {
    assert.equal(similarityToPercent(0.876), 88);
    assert.equal(similarityToPercent(-0.2), 0);
    assert.equal(similarityToPercent(1.5), 100);
  });

  it('ranks items descending by semantic similarity', () => {
    const query = [1, 0, 0];
    const ranked = rankBySemanticSimilarity(query, [
      { id: 'low', embedding: [0, 1, 0] },
      { id: 'high', embedding: [0.9, 0.1, 0] },
      { id: 'mid', embedding: [0.5, 0.5, 0] },
    ]);
    assert.deepEqual(
      ranked.map((r) => r.id),
      ['high', 'mid', 'low']
    );
    assert.ok(ranked[0].similarityScore > ranked[1].similarityScore);
  });
});
