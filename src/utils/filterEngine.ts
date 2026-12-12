import { 
  SearchResultCard, 
  LensType, 
  ComparisonTab, 
  CanvasItem, 
  GeneratedPlan, 
  GeneratedMatrix 
} from '../types/search';

/**
 * Filter search results based on lens, comparison tab, query and serendipity dial.
 * serendipityDial: 0 - 100
 */
export interface CardRelevanceInfo {
  score: number;
  hasTitleMatch: boolean;
  titleOccurrences: number;
  bodyOccurrences: number;
  totalOccurrences: number;
}

/**
 * Computes priority score based on user requirements:
 * 1. Search keyword is contained in the page title (major priority boost)
 * 2. Search keyword appears multiple times across the same page (title + snippet + keyPoints + tags)
 */
export function computeCardRelevance(
  card: SearchResultCard,
  query: string
): CardRelevanceInfo {
  if (!query || !query.trim()) {
    return {
      score: 0,
      hasTitleMatch: false,
      titleOccurrences: 0,
      bodyOccurrences: 0,
      totalOccurrences: 0,
    };
  }

  const qClean = query.trim().toLowerCase();
  const tokens = qClean.split(/[\s,、　+]+/g).filter(Boolean);

  const titleText = (card.originalTitle || card.title || '').toLowerCase();
  const snippetText = (card.snippet || '').toLowerCase();
  const keyPointsText = (card.keyPoints || []).join(' ').toLowerCase();
  const tagsText = (card.tags || []).join(' ').toLowerCase();
  const pageBody = `${snippetText} ${keyPointsText} ${tagsText}`;

  let titleOccurrences = 0;
  let bodyOccurrences = 0;

  // Exact phrase match in title
  if (tokens.length > 1 && titleText.includes(qClean)) {
    titleOccurrences += 3;
  }

  for (const token of tokens) {
    if (!token) continue;
    // Count token in title
    let tIdx = 0;
    while ((tIdx = titleText.indexOf(token, tIdx)) !== -1) {
      titleOccurrences += 1;
      tIdx += token.length;
    }

    // Count token in page body
    let bIdx = 0;
    while ((bIdx = pageBody.indexOf(token, bIdx)) !== -1) {
      bodyOccurrences += 1;
      bIdx += token.length;
    }
  }

  const hasTitleMatch = titleOccurrences > 0;
  const totalOccurrences = titleOccurrences + bodyOccurrences;

  // Multi-occurrence bonus (query appears multiple times on the same page)
  const multiOccurrenceBonus = totalOccurrences >= 2 ? (totalOccurrences * 150) : 0;

  // Prioritization score:
  // - Title match: massive +10,000 points (ensures pages with keyword in title are strictly prioritized)
  // - Title frequency: +1,000 per occurrence
  // - Body frequency: +100 per occurrence
  // - Multi-occurrence bonus: +150 per occurrence if >= 2
  const score =
    (hasTitleMatch ? 10000 : 0) +
    titleOccurrences * 1000 +
    bodyOccurrences * 100 +
    multiOccurrenceBonus;

  return {
    score,
    hasTitleMatch,
    titleOccurrences,
    bodyOccurrences,
    totalOccurrences,
  };
}

export function filterResults(
  items: SearchResultCard[],
  query: string,
  lens: LensType,
  serendipityDial: number,
  comparisonTab: ComparisonTab
): SearchResultCard[] {
  let filtered = [...items];

  // 1. Text Query Filter & Relevance Metric Calculation
  if (query.trim()) {
    const qLower = query.toLowerCase();
    const qTokens = qLower.split(/[\s,、　+]+/g).filter(Boolean);
    filtered = filtered.filter(item => {
      // Live server-returned search cards are already relevant even after UI auto-translation
      if (item.relevanceScore !== undefined) return true;
      if (item.tags.some(t => t.toLowerCase().includes(qLower))) return true;
      return qTokens.some(token =>
        (item.originalTitle || item.title).toLowerCase().includes(token) ||
        item.snippet.toLowerCase().includes(token) ||
        item.tags.some(t => t.toLowerCase().includes(token)) ||
        item.keyPoints.some(kp => kp.toLowerCase().includes(token))
      );
    });
  }

  // 2. Lens Filter
  if (lens !== 'all') {
    filtered = filtered.filter(item => item.lens.includes(lens));
  }

  // 3. Comparison Tab Filter
  if (comparisonTab === 'steps') {
    filtered = filtered.filter(item => item.comparisonCategory === 'step' || (item.stepNumber !== undefined && item.stepNumber >= 0));
  } else if (comparisonTab === 'pros_cons') {
    filtered = filtered.filter(item => 
      item.comparisonCategory === 'pro' || 
      item.comparisonCategory === 'con' ||
      item.lens.includes('critical') ||
      item.metrics?.some(m => m.positive !== undefined)
    );
  } else if (comparisonTab === 'cost') {
    filtered = filtered.filter(item => 
      item.comparisonCategory?.startsWith('cost') ||
      item.costEstimate ||
      item.tags.some(t => t.includes('コスト') || t.includes('TCO') || t.includes('ROI'))
    );
  }

  // 4. Calculate Relevance & Prioritize:
  // - 検索ワードが題名に含まれている
  // - 検索ワードが同じページに複数回にわたって使用されている
  filtered = filtered.map(card => {
    const rel = computeCardRelevance(card, query);
    return {
      ...card,
      relevanceScore: rel.score,
      titleMatched: rel.hasTitleMatch,
      queryOccurrences: rel.totalOccurrences,
    };
  });

  // 5. Ordering
  if (comparisonTab === 'steps') {
    // Steps preserve step sequence (1 -> 2 -> 3), but within same step, highest relevance first
    filtered.sort((a, b) => {
      const stepDiff = (a.stepNumber ?? 99) - (b.stepNumber ?? 99);
      if (stepDiff !== 0) return stepDiff;
      return (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0);
    });
  } else {
    // Primary ordering strictly by relevance score:
    // Keyword in Title > Frequency across page > Serendipity dial adjustment
    filtered.sort((a, b) => {
      const aRel = a.relevanceScore ?? 0;
      const bRel = b.relevanceScore ?? 0;

      if (aRel !== bRel) {
        return bRel - aRel; // Higher relevance score first
      }

      // Tie breaker: serendipity dial
      const aSerendipity = a.serendipityScore ?? 0;
      const bSerendipity = b.serendipityScore ?? 0;
      if (serendipityDial >= 50) {
        return bSerendipity - aSerendipity;
      }
      return (b.credibilityScore ?? 50) - (a.credibilityScore ?? 50);
    });
  }

  return filtered;
}

/**
 * Generate an Action Plan from canvas collected items
 */
export function generatePlanFromCanvas(canvasItems: CanvasItem[]): GeneratedPlan {
  if (canvasItems.length === 0) {
    return {
      title: '空のアクションプラン',
      summary: 'キャンバスにアイテムを追加して、自動計画を生成してください。',
      steps: []
    };
  }

  const steps = canvasItems.map((item, idx) => {
    const primaryKeyPoint = (item.keyPoints && item.keyPoints[0]) || (item.snippet ? item.snippet.slice(0, 60) : '');
    return {
      step: idx + 1,
      task: `【フェーズ ${idx + 1}】${(item.title || '').slice(0, 32)}... の方針策定`,
      details: `${item.source || '知見'} の知見を反映: ${primaryKeyPoint}`,
      estimatedTime: `約 ${(idx + 1) * 2} 週間`
    };
  });

  return {
    title: `自律的プロジェクト実行プラン（${canvasItems.length}件の知見を統合）`,
    summary: `収集された ${canvasItems.length} 件の文献・リアルボイス・技術仕様に基づき、リスクを回避しながら段階的導入を完遂するロードマップです。`,
    steps
  };
}

/**
 * Generate a Comparison Matrix from canvas items
 */
export function generateMatrixFromCanvas(canvasItems: CanvasItem[]): GeneratedMatrix {
  if (canvasItems.length === 0) {
    return {
      headers: ['項目', 'ステータス', '要約'],
      rows: []
    };
  }

  const headers = ['着眼点 / 資料名', '主要ソース', '信頼度 / タグ', 'コアインサイト', '留意点・リスク'];
  
  const rows = canvasItems.map(item => ({
    name: item.title || '無題',
    values: [
      item.title || '無題',
      item.source || '出典なし',
      (item.tags || []).slice(0, 2).join(', ') || 'タグなし',
      (item.keyPoints && item.keyPoints[0]) || (item.snippet ? item.snippet.slice(0, 40) : ''),
      (item.lens || []).includes('critical') ? '注意：潜在的リスク・過度な依存の懸念あり' : '推奨：標準的プラクティス'
    ]
  }));

  return { headers, rows };
}

/**
 * Generate Executive Synthesis from canvas items
 */
export function generateSummaryFromCanvas(canvasItems: CanvasItem[]): string {
  if (canvasItems.length === 0) return '収集されたアイテムがありません。';

  const bulletPoints = canvasItems
    .map(i => `・**${i.title || '無題'}** (${i.source || '知見'}): ${(i.snippet || '').slice(0, 80)}...`)
    .join('\n');

  return `### 【総合エグゼクティブ・サマリー】\n収集された ${canvasItems.length} 件の多次元エビデンスを統合しました。\n\n${bulletPoints}\n\n**総括結論:**\n単一の観点にとらわれず、理論的基盤・運用上の現実・潜在的批判をバランス良く統合した多層的アプローチが推奨されます。`;
}
