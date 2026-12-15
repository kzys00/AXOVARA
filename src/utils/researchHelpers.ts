import type {
  CanvasItem,
  CitationItem,
  ExpertiseLevel,
  ResearchReport,
} from '../types/search.ts';

export const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Strips inline citation markers ([1], [1, 2], 【出典:...】) and raw URLs
 * from report body text so the "調査結果" tab stays completely clean ("レポートに引用源は入れない").
 */
export function stripCitationsFromReportText(text: string): string {
  if (!text) return '';
  return text
    // Remove numeric citation brackets like [1], [2, 3], [1][2]
    .replace(/\s*\[\d+(?:\s*[,、-]\s*\d+)*\]/g, '')
    // Remove explicit source brackets like [出典: ...], 【引用元: ...】
    .replace(/\s*[【\[](?:出典|引用|引用元|Source|Ref)[^\]】]*[】\]]/gi, '')
    // Remove bare inline URLs inside report prose
    .replace(/\s*\(?https?:\/\/[^\s)]+\)?/gi, '')
    // Clean extra spaces before Japanese punctuation or line breaks
    .replace(/[ \t]+([。、．，])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Returns true if the 1-hour recent searches cache has expired and needs a lightweight refresh.
 */
export function isHourlyCacheExpired(lastFetchedAt: number, now: number = Date.now()): boolean {
  if (!lastFetchedAt || lastFetchedAt <= 0) return true;
  return now - lastFetchedAt >= ONE_HOUR_MS;
}

/**
 * Sorts citations prioritizing authoritative official websites and peer-reviewed papers,
 * then by Decision API authorityScore descending.
 */
export function sortCitationsByAuthority(citations: CitationItem[]): CitationItem[] {
  const categoryWeight: Record<CitationItem['sourceCategory'], number> = {
    official: 3,
    paper: 3,
    benchmark: 2,
    maps: 2,
    community: 1,
  };
  return [...citations].sort((a, b) => {
    const officialDiff = (b.isOfficialOrPaper ? 1 : 0) - (a.isOfficialOrPaper ? 1 : 0);
    if (officialDiff !== 0) return officialDiff;
    const scoreDiff = (b.authorityScore || 0) - (a.authorityScore || 0);
    if (scoreDiff !== 0) return scoreDiff;
    return (categoryWeight[b.sourceCategory] || 0) - (categoryWeight[a.sourceCategory] || 0);
  });
}

/**
 * Resolves expertise level label in Japanese.
 */
export function getExpertiseLevelLabel(level: ExpertiseLevel): string {
  if (level === 'beginner') return '入門・初学者向け（用語補足付き）';
  if (level === 'expert') return '専門家・技術者向け（深掘り仕様）';
  return '実務・一般向け（バランス解説）';
}

/**
 * Infers expertise level from clarification answers if explicit selection exists.
 */
export function inferExpertiseFromAnswers(
  answers: { questionId: string; selectedLabels: string[] }[],
  fallback: ExpertiseLevel = 'intermediate'
): ExpertiseLevel {
  const joined = answers.flatMap((a) => a.selectedLabels).join(' ').toLowerCase();
  if (!joined) return fallback;
  if (
    joined.includes('初心者') ||
    joined.includes('入門') ||
    joined.includes('基礎') ||
    joined.includes('はじめて') ||
    joined.includes('やさしく') ||
    joined.includes('専門用語なし') ||
    joined.includes('ゼロから') ||
    joined.includes('beginner')
  ) {
    return 'beginner';
  }
  if (
    joined.includes('専門') ||
    joined.includes('論文') ||
    joined.includes('研究者') ||
    joined.includes('上級') ||
    joined.includes('実装') ||
    joined.includes('くわしい仕組み') ||
    joined.includes('しっかり') ||
    joined.includes('expert')
  ) {
    return 'expert';
  }
  return fallback;
}

export type ResearchDepth = 'quick' | 'standard' | 'thorough';

/**
 * Infers user's desired search time & thoroughness from clarification answers.
 */
export function inferResearchDepthFromAnswers(
  answers: { questionId: string; question?: string; selectedLabels: string[] }[]
): ResearchDepth {
  const joined = answers
    .map((a) => `${a.questionId} ${(a.selectedLabels || []).join(' ')}`)
    .join(' ')
    .toLowerCase();

  if (
    joined.includes('サクッと') ||
    joined.includes('短め') ||
    joined.includes('手早く') ||
    joined.includes('要点だけ') ||
    joined.includes('quick')
  ) {
    return 'quick';
  }
  if (
    joined.includes('じっくり') ||
    joined.includes('多角') ||
    joined.includes('長め') ||
    joined.includes('高精度') ||
    joined.includes('徹底') ||
    joined.includes('たくさん') ||
    joined.includes('thorough')
  ) {
    return 'thorough';
  }
  return 'standard';
}

/**
 * Builds clean Markdown representation of a structured ResearchReport.
 */
export function buildResearchReportMarkdown(report: ResearchReport): string {
  const lines: string[] = [];
  lines.push(`# ${report.title}`);
  lines.push('');
  lines.push(`- 調査テーマ: ${report.query}`);
  lines.push(`- 構成レベル: ${getExpertiseLevelLabel(report.expertiseLevel)}`);
  lines.push(`- 作成日時: ${new Date(report.createdAt).toLocaleString('ja-JP')}`);
  if (report.attachedFileName) {
    lines.push(`- 参照アップロード資料: ${report.attachedFileName}`);
  }
  lines.push('');
  lines.push('## 要約');
  lines.push(stripCitationsFromReportText(report.executiveSummary));
  lines.push('');

  for (const sec of report.sections) {
    lines.push(`## ${sec.heading}`);
    lines.push(stripCitationsFromReportText(sec.body));
    if (sec.keyTakeaway) {
      lines.push('');
      lines.push(`> ポイント: ${stripCitationsFromReportText(sec.keyTakeaway)}`);
    }
    lines.push('');
  }

  if (report.glossary.length > 0) {
    lines.push('## 専門用語の補足');
    for (const g of report.glossary) {
      lines.push(`- **${g.term}**: ${g.explanation}`);
    }
    lines.push('');
  }

  if (report.figures.length > 0) {
    lines.push('## 図表・ビジュアル資料');
    for (const fig of report.figures) {
      lines.push(`- ${fig.caption}（引用元: ${fig.sourceTitle} - ${fig.sourceUrl}）`);
    }
    lines.push('');
  }

  if (report.citations.length > 0) {
    lines.push('## 引用元一覧');
    report.citations.forEach((cit, idx) => {
      lines.push(`### ${idx + 1}. ${cit.title}`);
      lines.push(`- リンク: ${cit.url}`);
      lines.push(`- 書抜: ${cit.excerpt}`);
      lines.push('');
    });
  }

  return lines.join('\n');
}

/**
 * Builds clean Markdown export for all items & saved reports in Action Canvas.
 */
export function buildCanvasMarkdown(items: CanvasItem[], unifiedSynthesis?: string): string {
  const lines: string[] = [];
  lines.push('# Axovara アクション・キャンバス エクスポート');
  lines.push('');
  lines.push(`生成日時: ${new Date().toLocaleString('ja-JP')}`);
  lines.push(`保存件数: ${items.length} 件`);
  lines.push('');

  if (unifiedSynthesis && unifiedSynthesis.trim()) {
    lines.push('## 統合要約レポート');
    lines.push(unifiedSynthesis.trim());
    lines.push('');
  }

  lines.push('## 保存された調査結果・知見・画像');
  lines.push('');

  items.forEach((item, idx) => {
    lines.push(`### ${idx + 1}. ${item.title}`);
    lines.push(`- 種別/出典: ${item.source}`);
    if (item.url && item.url !== '#') {
      lines.push(`- URL: ${item.url}`);
    }
    lines.push('');
    if (item.itemType === 'image' && item.imageUrl) {
      lines.push(`![${item.title}](${item.imageUrl})`);
      lines.push('');
      if (item.snippet) {
        lines.push(item.snippet);
        lines.push('');
      }
    } else if (item.savedReport) {
      lines.push(stripCitationsFromReportText(item.savedReport.executiveSummary));
      lines.push('');
      for (const sec of item.savedReport.sections) {
        lines.push(`#### ${sec.heading}`);
        lines.push(stripCitationsFromReportText(sec.body));
        lines.push('');
      }
    } else {
      lines.push(item.snippet);
      if (item.keyPoints.length > 0) {
        lines.push('');
        item.keyPoints.forEach((kp) => lines.push(`- ${kp}`));
      }
      lines.push('');
    }
  });

  return lines.join('\n');
}
