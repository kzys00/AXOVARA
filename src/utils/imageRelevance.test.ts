import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGeminiImageJudgments,
  computeHeuristicImageRelevance,
  isNoisyImageUrlOrLabel,
  tokenizeRelevanceTerms,
} from './imageRelevance';
import type { PictureItem } from '../types/search';

const sampleItems: PictureItem[] = [
  {
    id: 'img-1',
    title: 'IMG_202401',
    imageUrl: 'https://example.org/photosynthesis-diagram.png',
    thumbnailUrl: 'https://example.org/photosynthesis-diagram.png',
    sourceTitle: '光合成の仕組みと葉緑体の働き - 理化学解説',
    sourceUrl: 'https://example.go.jp/biology/photosynthesis',
    domain: 'example.go.jp',
    sourceDescription: '植物の葉緑体で行われる光合成の図解ページ',
    width: 800,
    height: 600,
  },
  {
    id: 'img-2',
    title: 'Sunset skyline city buildings',
    imageUrl: 'https://stock.example.com/sunset.jpg',
    thumbnailUrl: 'https://stock.example.com/sunset.jpg',
    sourceTitle: 'Free Sunset Wallpapers',
    sourceUrl: 'https://stock.example.com/sunset',
    domain: 'stock.example.com',
    width: 600,
    height: 400,
  },
  {
    id: 'img-3',
    title: '葉緑体電子伝達系図解',
    imageUrl: 'https://ja.wikipedia.org/wiki/File:Chloroplast.png',
    thumbnailUrl: 'https://ja.wikipedia.org/wiki/File:Chloroplast.png',
    sourceTitle: '光合成 - Wikipedia',
    sourceUrl: 'https://ja.wikipedia.org/wiki/%E5%85%89%E5%90%88%E6%88%90',
    domain: 'ja.wikipedia.org',
    width: 900,
    height: 550,
  },
];

test('isNoisyImageUrlOrLabel catches icons, favicons, sprites, and svgs', () => {
  assert.equal(isNoisyImageUrlOrLabel('https://example.com/assets/favicon.png'), true);
  assert.equal(isNoisyImageUrlOrLabel('https://example.com/site-logo.jpg'), true);
  assert.equal(isNoisyImageUrlOrLabel('https://example.com/diagram.svg'), true);
  assert.equal(isNoisyImageUrlOrLabel('https://example.com/mount-fuji-diagram.png', 'Mount Fuji diagram'), false);
});

test('tokenizeRelevanceTerms extracts clean search tokens including around Japanese particles', () => {
  const tokens = tokenizeRelevanceTerms('光合成の仕組み');
  assert.ok(tokens.includes('光合成'));
  assert.ok(tokens.includes('仕組み'));
});

test('computeHeuristicImageRelevance boosts matching hosting page title and authoritative domain', () => {
  const relevantScore = computeHeuristicImageRelevance(sampleItems[0], '光合成', '図解');
  const unrelatedScore = computeHeuristicImageRelevance(sampleItems[1], '光合成', '図解');
  assert.ok(relevantScore > unrelatedScore + 25);
});

test('applyGeminiImageJudgments removes off-topic items, filters by tab assignment, and sorts by score', () => {
  const result = applyGeminiImageJudgments(
    sampleItems,
    [
      {
        id: 'img-1',
        relevant: true,
        score: 88,
        cleanTitle: '葉緑体と光合成の基本図解',
        assignedTabIds: ['tab-base', 'tab-1'],
        reason: '掲載ページ「光合成の仕組みと葉緑体の働き」内の図解',
      },
      {
        id: 'img-2',
        relevant: false,
        score: 12,
        assignedTabIds: [],
      },
      {
        id: 'img-3',
        relevant: true,
        score: 95,
        cleanTitle: '光合成における電子伝達系の構造図',
        assignedTabIds: ['tab-base', 'tab-1'],
        reason: 'Wikipedia「光合成」解説ページ内の構造図',
      },
    ],
    {
      query: '光合成',
      addedKeyword: '図解',
      targetTabId: 'tab-1',
      minScore: 50,
    }
  );

  assert.equal(result.length, 2);
  assert.equal(result[0].id, 'img-3');
  assert.equal(result[0].title, '光合成における電子伝達系の構造図');
  assert.equal(result[0].relevanceScore, 95);
  assert.equal(result[1].id, 'img-1');
  assert.ok(result.every((item) => item.id !== 'img-2'));
});

test('computeHeuristicImageRelevance uses bilingual extraMatchQuery and deprioritizes unrelated language diagram variants', () => {
  const enOverview: PictureItem = {
    id: 'en-ov',
    title: 'Photosynthesis Overview',
    imageUrl: 'https://commons.wikimedia.org/wiki/File:Photosynthesis_Overview.png',
    thumbnailUrl: 'https://commons.wikimedia.org/wiki/File:Photosynthesis_Overview.png',
    sourceTitle: 'Photosynthesis Overview - Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Photosynthesis_Overview.png',
    domain: 'commons.wikimedia.org',
  };
  const jvVariant: PictureItem = {
    ...enOverview,
    id: 'jv-ov',
    title: 'Simple photosynthesis overview-jv',
  };
  const offTopic: PictureItem = {
    id: 'food',
    title: 'Terence McKenna',
    imageUrl: 'https://en.wikipedia.org/wiki/Terence_McKenna',
    thumbnailUrl: 'https://en.wikipedia.org/wiki/Terence_McKenna',
    sourceTitle: 'Terence McKenna - Wikipedia (EN)',
    sourceUrl: 'https://en.wikipedia.org/wiki/Terence_McKenna',
    domain: 'en.wikipedia.org',
  };
  const enScore = computeHeuristicImageRelevance(enOverview, '光合成', undefined, 'photosynthesis');
  const jvScore = computeHeuristicImageRelevance(jvVariant, '光合成', undefined, 'photosynthesis');
  const offScore = computeHeuristicImageRelevance(offTopic, '光合成', undefined, 'photosynthesis');
  assert.ok(enScore > jvScore);
  assert.ok(enScore > offScore + 35);
});
