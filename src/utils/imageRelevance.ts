import type { PictureItem } from '../types/search';

const NOISY_URL_PATTERNS = [
  'favicon',
  'apple-touch-icon',
  'site-logo',
  'site_logo',
  'header-logo',
  'header_logo',
  'footer-logo',
  'footer_logo',
  'nav-logo',
  'nav_logo',
  'brand-logo',
  'commons-logo',
  'ambox_',
  'question_book',
  'padlock',
  'speakerlink',
  'edit-clear',
  'crystal_',
  'avatar',
  'gravatar',
  'badge',
  'pixel',
  'sprite',
  'spacer',
  '1x1',
  'blank.',
  'spinner',
  'loading',
  'noimage',
  'no_image',
  'no-image',
  'placeholder',
  'default-thumb',
  'emoji',
  'doubleclick',
  'adsystem',
  'analytics',
  'share_btn',
  'sns_icon',
  '.svg',
  '.ico',
  '.gif',
];

const GENERIC_ALT_LABELS = new Set([
  '記事アイキャッチ・図版',
  'web資料内の図版',
  'wikimedia image',
  'image',
  'photo',
  'picture',
  'thumbnail',
  'img',
]);

const HIGH_TRUST_DOMAIN_HINTS = [
  '.go.jp',
  '.gov',
  '.edu',
  '.ac.jp',
  'wikipedia.org',
  'wikimedia.org',
  'jaxa.jp',
  'nasa.gov',
  'jst.go.jp',
  'nedo.go.jp',
  'nature.com',
  'science.org',
  'sciencedirect.com',
  'springer.com',
  'ieee.org',
  'arxiv.org',
  'qiita.com',
  'zenn.dev',
  'github.com',
];

export interface GeminiImageJudgment {
  id: string;
  relevant: boolean;
  score: number;
  cleanTitle?: string;
  assignedTabIds?: string[];
  reason?: string;
}

export function isNoisyImageUrlOrLabel(
  imageUrl: string,
  title?: string,
  alt?: string
): boolean {
  const lowerUrl = String(imageUrl || '').trim().toLowerCase();
  if (!lowerUrl) return true;
  if (NOISY_URL_PATTERNS.some((pat) => lowerUrl.includes(pat))) {
    return true;
  }
  const combinedLabel = `${title || ''} ${alt || ''}`.trim().toLowerCase();
  if (
    combinedLabel.includes('favicon') ||
    combinedLabel.includes('icon sprite') ||
    combinedLabel.includes('tracking pixel') ||
    combinedLabel.includes('spacer')
  ) {
    return true;
  }
  return false;
}

export function tokenizeRelevanceTerms(text: string): string[] {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/[？?！!。、,.\n\r「」『』（）()\[\]:：\/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens = new Set<string>();
  for (const part of cleaned.split(' ')) {
    const trimmed = part.trim();
    if (trimmed.length >= 2) {
      tokens.add(trimmed);
    }
    // Extract Japanese/CJK sub-chunks split around common particles for better matching
    const subParts = trimmed
      .split(/(?:の|を|に|が|と|は|で|へ|から|まで|より|について|とは)/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    for (const sp of subParts) {
      tokens.add(sp);
    }
  }
  return Array.from(tokens);
}

export function computeHeuristicImageRelevance(
  item: PictureItem,
  query: string,
  addedKeyword?: string,
  extraMatchQuery?: string
): number {
  let score = 42;

  const baseTerms = tokenizeRelevanceTerms(query);
  const extraTerms = extraMatchQuery ? tokenizeRelevanceTerms(extraMatchQuery) : [];
  const allMatchTerms = Array.from(new Set([...baseTerms, ...extraTerms]));
  const addedTerms = addedKeyword ? tokenizeRelevanceTerms(addedKeyword) : [];
  const sourceText = `${item.sourceTitle || ''} ${item.sourceDescription || ''}`.toLowerCase();
  const imageText = `${item.title || ''} ${item.caption || ''}`.toLowerCase();
  const fullText = `${sourceText} ${imageText} ${item.sourceUrl || ''}`.toLowerCase();

  if (allMatchTerms.length > 0) {
    const primaryMatch = baseTerms.some((t) => fullText.includes(t));
    const extraMatch = extraTerms.some((t) => fullText.includes(t));
    const sourceHits = allMatchTerms.filter((t) => sourceText.includes(t)).length;
    const imageHits = allMatchTerms.filter((t) => imageText.includes(t)).length;

    const denom = Math.max(1, Math.min(allMatchTerms.length, 3));
    score += Math.min(30, Math.round((sourceHits / denom) * 28));
    score += Math.min(24, Math.round((imageHits / denom) * 22));

    if (!primaryMatch && !extraMatch) {
      score -= 22;
    }
  }

  if (addedTerms.length > 0) {
    const addedMatchCount = addedTerms.filter((t) => fullText.includes(t)).length;
    if (addedMatchCount > 0) {
      score += Math.min(18, Math.round((addedMatchCount / addedTerms.length) * 16));
    }
  }

  const domLower = String(item.domain || '').toLowerCase();
  if (HIGH_TRUST_DOMAIN_HINTS.some((hint) => domLower.includes(hint))) {
    score += 8;
  }

  // Lightly deprioritize translated Commons/Wikipedia diagram files in non-target minor script variants
  const titleLower = String(item.title || '').trim().toLowerCase();
  if (
    domLower.includes('wikimedia.org') &&
    /(?:^|[\s_-])(ar|bn|el|fa|hi|hy|id|jv|kk|km|kn|ml|mr|my|ne|pa|pl|pt|ro|ru|si|ta|te|th|tr|uk|vi)$/.test(titleLower)
  ) {
    score -= 14;
  }

  if (typeof item.width === 'number' && typeof item.height === 'number' && item.width > 0 && item.height > 0) {
    if (item.width >= 400 && item.height >= 240) {
      score += 6;
    } else if (item.width < 150 || item.height < 120) {
      score -= 18;
    }
  }

  if (GENERIC_ALT_LABELS.has(titleLower) && (!item.sourceTitle || item.sourceTitle === item.domain)) {
    score -= 12;
  }

  return Math.max(0, Math.min(100, score));
}

export function applyGeminiImageJudgments(
  candidates: PictureItem[],
  judgments: GeminiImageJudgment[],
  options?: {
    query?: string;
    addedKeyword?: string;
    extraMatchQuery?: string;
    targetTabId?: string;
    minScore?: number;
    maxResults?: number;
  }
): PictureItem[] {
  const minScore = options?.minScore ?? 48;
  const maxResults = options?.maxResults ?? candidates.length;
  const judgmentMap = new Map<string, GeminiImageJudgment>();

  for (const j of judgments) {
    if (j && j.id) {
      judgmentMap.set(String(j.id), j);
    }
  }

  const hasJudgments = judgmentMap.size > 0;
  const scored: Array<{ item: PictureItem; rankScore: number }> = [];
  const seenUrls = new Set<string>();

  for (const cand of candidates) {
    const normUrl = String(cand.imageUrl || '').trim().toLowerCase();
    if (!normUrl || seenUrls.has(normUrl)) continue;

    const j = judgmentMap.get(cand.id);
    const heuristic = computeHeuristicImageRelevance(
      cand,
      options?.query || '',
      options?.addedKeyword,
      options?.extraMatchQuery
    );

    if (hasJudgments && j) {
      if (!j.relevant || j.score < minScore) {
        continue;
      }
      if (
        options?.targetTabId &&
        Array.isArray(j.assignedTabIds) &&
        j.assignedTabIds.length > 0 &&
        !j.assignedTabIds.includes(options.targetTabId)
      ) {
        if (options.targetTabId !== 'tab-base') {
          continue;
        }
      }
      seenUrls.add(normUrl);
      const cleanTitle =
        j.cleanTitle && j.cleanTitle.trim().length >= 2 ? j.cleanTitle.trim() : cand.title;
      const clampedScore = Math.max(0, Math.min(100, Math.round(j.score)));
      scored.push({
        item: {
          ...cand,
          title: cleanTitle,
          relevanceScore: clampedScore,
          relevanceReason: j.reason ? String(j.reason).trim() : cand.relevanceReason,
        },
        rankScore: clampedScore * 10 + heuristic,
      });
    } else if (!hasJudgments) {
      seenUrls.add(normUrl);
      scored.push({
        item: {
          ...cand,
          relevanceScore: heuristic,
        },
        rankScore: heuristic * 10,
      });
    } else {
      if (heuristic >= Math.max(60, minScore)) {
        seenUrls.add(normUrl);
        scored.push({
          item: {
            ...cand,
            relevanceScore: heuristic,
          },
          rankScore: heuristic * 8,
        });
      }
    }
  }

  scored.sort((a, b) => b.rankScore - a.rankScore);
  return scored.slice(0, maxResults).map((s) => s.item);
}
