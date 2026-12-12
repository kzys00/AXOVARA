import test from 'node:test';
import assert from 'node:assert/strict';
import { filterResults, generatePlanFromCanvas, generateMatrixFromCanvas } from './filterEngine';
import { MOCK_SEARCH_RESULTS } from '../data/mockData';
import { CanvasItem } from '../types/search';

const sampleItems = MOCK_SEARCH_RESULTS.default;

test('filterResults filters by lens properly', () => {
  const expertResults = filterResults(sampleItems, '', 'expert', 0, 'all');
  assert.ok(expertResults.length > 0);
  expertResults.forEach(r => assert.ok(r.lens.includes('expert')));

  const beginnerResults = filterResults(sampleItems, '', 'beginner', 0, 'all');
  assert.ok(beginnerResults.length > 0);
  beginnerResults.forEach(r => assert.ok(r.lens.includes('beginner')));
});

test('filterResults filters by comparison tab', () => {
  const stepResults = filterResults(sampleItems, '', 'all', 0, 'steps');
  assert.ok(stepResults.length > 0);
  stepResults.forEach(r => assert.ok(r.comparisonCategory === 'step' || (r.stepNumber !== undefined && r.stepNumber >= 0)));

  const costResults = filterResults(sampleItems, '', 'all', 0, 'cost');
  assert.ok(costResults.length > 0);
  costResults.forEach(r => {
    const isCost = r.comparisonCategory?.startsWith('cost') || Boolean(r.costEstimate) || r.tags.some(t => t.includes('コスト') || t.includes('TCO'));
    assert.ok(isCost);
  });
});

test('serendipity dial prioritizes serendipity items at 100', () => {
  const serendipityHigh = filterResults(sampleItems, '', 'all', 100, 'all');
  assert.ok((serendipityHigh[0].serendipityScore ?? 0) >= 80);

  const serendipityLow = filterResults(sampleItems, '', 'all', 0, 'all');
  assert.ok((serendipityLow[0].serendipityScore ?? 0) < 50);
});

test('generatePlanFromCanvas constructs structured roadmap', () => {
  const canvasItems: CanvasItem[] = [
    {
      id: 'item-1',
      title: 'テストアイテム1',
      source: '出典元A',
      snippet: 'テストスニペット',
      keyPoints: ['ポイント1'],
      lens: ['expert'],
      tags: ['テスト'],
      addedAt: Date.now()
    }
  ];

  const plan = generatePlanFromCanvas(canvasItems);
  assert.equal(plan.steps.length, 1);
  assert.ok(plan.steps[0].task.includes('テストアイテム1'));
});

test('generateMatrixFromCanvas constructs matrix table', () => {
  const canvasItems: CanvasItem[] = [
    {
      id: 'item-1',
      title: 'マトリクス項目1',
      source: '出典元A',
      snippet: 'スニペットA',
      keyPoints: ['キーポイントA'],
      lens: ['expert'],
      tags: ['タグ1'],
      addedAt: Date.now()
    }
  ];

  const matrix = generateMatrixFromCanvas(canvasItems);
  assert.equal(matrix.rows.length, 1);
  assert.equal(matrix.rows[0].values[0], 'マトリクス項目1');
});
