import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanvasMarkdown,
  buildResearchReportMarkdown,
  inferExpertiseFromAnswers,
  inferResearchDepthFromAnswers,
  isHourlyCacheExpired,
  ONE_HOUR_MS,
  sortCitationsByAuthority,
  stripCitationsFromReportText,
} from './researchHelpers';
import { cycleAppMode } from './modeConfig';
import { CitationItem, ResearchReport } from '../types/search';

test('stripCitationsFromReportText removes bracket numbers, source tags, and inline URLs', () => {
  const dirty =
    '量子アニーリングは組合せ最適化に有効です [1, 2]。公式仕様（https://example.com/spec）に記載があります [出典: 公式サイト]。';
  const cleaned = stripCitationsFromReportText(dirty);
  assert.equal(cleaned.includes('[1'), false);
  assert.equal(cleaned.includes('https://'), false);
  assert.equal(cleaned.includes('出典'), false);
  assert.equal(cleaned.includes('量子アニーリングは組合せ最適化に有効です。'), true);
});

test('isHourlyCacheExpired returns true only when >= 1 hour has passed', () => {
  const base = 1_700_000_000_000;
  assert.equal(isHourlyCacheExpired(0, base), true);
  assert.equal(isHourlyCacheExpired(base, base + ONE_HOUR_MS - 1000), false);
  assert.equal(isHourlyCacheExpired(base, base + ONE_HOUR_MS), true);
});

test('sortCitationsByAuthority ranks official/paper sources and higher authorityScore first', () => {
  const input: CitationItem[] = [
    {
      id: 'c1',
      title: 'Community Blog',
      url: 'https://blog.example.com',
      domain: 'blog.example.com',
      sourceCategory: 'community',
      authorityScore: 95,
      isOfficialOrPaper: false,
      excerpt: 'blog quote',
    },
    {
      id: 'c2',
      title: 'arXiv Paper',
      url: 'https://arxiv.org/abs/1234',
      domain: 'arxiv.org',
      sourceCategory: 'paper',
      authorityScore: 88,
      isOfficialOrPaper: true,
      excerpt: 'paper quote',
    },
    {
      id: 'c3',
      title: 'Official Docs',
      url: 'https://docs.example.org',
      domain: 'docs.example.org',
      sourceCategory: 'official',
      authorityScore: 96,
      isOfficialOrPaper: true,
      excerpt: 'official quote',
    },
  ];
  const sorted = sortCitationsByAuthority(input);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ['c3', 'c2', 'c1']
  );
});

test('inferExpertiseFromAnswers detects beginner and expert options accurately', () => {
  assert.equal(
    inferExpertiseFromAnswers([{ questionId: 'q1', selectedLabels: ['初心者・入門からわかりやすく'] }]),
    'beginner'
  );
  assert.equal(
    inferExpertiseFromAnswers([{ questionId: 'q1', selectedLabels: ['専門家・論文レベルの実装詳細'] }]),
    'expert'
  );
  assert.equal(
    inferExpertiseFromAnswers([{ questionId: 'q1', selectedLabels: ['概要をバランス良く'] }], 'intermediate'),
    'intermediate'
  );
});

test('buildResearchReportMarkdown and buildCanvasMarkdown generate clean Markdown without inline numeric citations', () => {
  const report: ResearchReport = {
    id: 'rep-1',
    query: 'RAG設計',
    expertiseLevel: 'beginner',
    title: 'RAG設計入門レポート',
    executiveSummary: 'RAGは検索結果を根拠にして回答精度を高める手法です [1]。',
    sections: [
      {
        id: 's1',
        heading: '基本構造',
        body: 'ベクトル検索とキーワード検索を組み合わせます https://example.com 。',
        keyTakeaway: 'ハイブリッド検索が有効',
      },
    ],
    glossary: [{ term: 'Embedding', explanation: 'テキストを数値ベクトルに変換する技術' }],
    figures: [],
    citations: [
      {
        id: 'cit-1',
        title: '公式ドキュメント',
        url: 'https://docs.example.com',
        domain: 'docs.example.com',
        sourceCategory: 'official',
        authorityScore: 94,
        isOfficialOrPaper: true,
        excerpt: 'Hybrid retrieval improves recall across technical domains.',
      },
    ],
    chainNodes: [],
    createdAt: 1_700_000_000_000,
  };

  const md = buildResearchReportMarkdown(report);
  assert.equal(md.includes('# RAG設計入門レポート'), true);
  assert.equal(md.includes('[1]'), false);
  assert.equal(md.includes('## 引用元一覧'), true);

  const canvasMd = buildCanvasMarkdown([
    {
      id: report.id,
      title: report.title,
      source: 'Axovara 調査レポート',
      snippet: report.executiveSummary,
      keyPoints: [],
      lens: ['all'],
      tags: ['RAG'],
      addedAt: 1_700_000_000_000,
      itemType: 'report',
      savedReport: report,
    },
    {
      id: 'img-1',
      title: 'Diagram Image',
      source: 'example.org',
      snippet: 'Sample diagram preview',
      keyPoints: ['CC-BY'],
      lens: ['all'],
      tags: ['PICTURES'],
      url: 'https://example.org/page',
      imageUrl: 'https://example.org/diagram.png',
      addedAt: 1_700_000_000_100,
      itemType: 'image',
    },
  ]);
  assert.equal(canvasMd.includes('## 保存された調査結果・知見・画像'), true);
  assert.equal(canvasMd.includes('#### 基本構造'), true);
  assert.equal(canvasMd.includes('![Diagram Image](https://example.org/diagram.png)'), true);
});

test('inferResearchDepthFromAnswers maps quick, standard, and thorough effort answers', () => {
  assert.equal(
    inferResearchDepthFromAnswers([
      { questionId: 'q_effort', selectedLabels: ['サクッと短め（要点だけ手早く確認）'] },
    ]),
    'quick'
  );
  assert.equal(
    inferResearchDepthFromAnswers([
      { questionId: 'q_effort', selectedLabels: ['じっくり長め（公式・論文をたくさん集めて高精度に）'] },
    ]),
    'thorough'
  );
  assert.equal(
    inferResearchDepthFromAnswers([
      { questionId: 'q_effort', selectedLabels: ['ふつう（バランスよくしっかり調べる）'] },
    ]),
    'standard'
  );
});

test('cycleAppMode cycles cleanly forward and backward across all 4 modes', () => {
  assert.equal(cycleAppMode('research', 1), 'pictures');
  assert.equal(cycleAppMode('pictures', 1), 'words');
  assert.equal(cycleAppMode('words', 1), 'sites');
  assert.equal(cycleAppMode('sites', 1), 'research');
  assert.equal(cycleAppMode('research', -1), 'sites');
  assert.equal(cycleAppMode('sites', -1), 'words');
});
