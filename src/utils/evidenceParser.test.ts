import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { verifyEvidencePoints } from './evidenceParser.ts';

describe('evidence grounding verifier', () => {
  it('verifies quotes strictly present in knowledge card body sections', () => {
    const sections = [
      { id: 'title', label: 'タイトル', text: 'Rust vs Go の比較レポート' },
      { id: 'snippet', label: '概要文', text: 'Rustはゼロコスト抽象化によりp99レイテンシが安定します。' },
      { id: 'kp-1', label: '要点 #1', text: 'Go言語は学習コストが低く開発速度に優れています。' },
    ];

    const verified = verifyEvidencePoints(
      [
        {
          point: 'レイテンシの安定性がRustの強み',
          sourceSection: '概要文',
          exactQuote: 'ゼロコスト抽象化によりp99レイテンシが安定します',
        },
        {
          point: 'Goは習得しやすい',
          sourceSection: '不明',
          exactQuote: '学習コストが低く開発速度に優れています',
        },
        {
          point: '捏造された主張',
          sourceSection: '概要文',
          exactQuote: 'メモリ消費量が99倍に増えるという全く書かれていない文言',
        },
      ],
      sections
    );

    assert.equal(verified[0].verifiedInText, true);
    assert.equal(verified[0].sourceSection, '概要文');
    assert.equal(verified[1].verifiedInText, true);
    assert.equal(verified[1].sourceSection, '要点 #1');
    assert.equal(verified[2].verifiedInText, false);
  });
});
