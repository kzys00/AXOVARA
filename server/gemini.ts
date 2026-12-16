import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import { extractDomain, isGoogleSearchOrRedirectUrl, isSafeExternalUrl } from '../src/utils/linkUtils.ts';
import {
  applyGeminiImageJudgments,
  computeHeuristicImageRelevance,
  isNoisyImageUrlOrLabel,
  type GeminiImageJudgment,
} from '../src/utils/imageRelevance.ts';
import type {
  AppMode,
  GlobalPoolSummary,
  MapPlaceLink,
  PictureItem,
  PoolBufferEntry,
  RecentSearchEntry,
  SupportedLanguageCode,
} from '../src/types/search.ts';
import { ONE_HOUR_MS } from '../src/utils/researchHelpers.ts';
import {
  buildHourlyRankingFromBuffer,
  upsertPoolBufferEntries,
} from '../src/utils/recentRanking.ts';

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

export function hasGeminiKey(): boolean {
  return Boolean(GEMINI_API_KEY && GEMINI_API_KEY !== 'MY_GEMINI_API_KEY' && GEMINI_API_KEY.trim().length > 0);
}

// Shared module-scope standard client (default API version + User-Agent telemetry)
export const ai = new GoogleGenAI({
  apiKey: GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated module-scope Live API client (v1beta required for BidiGenerateContent)
export const liveAi = new GoogleGenAI({
  apiKey: GEMINI_API_KEY || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated module-scope Decisions API client (v1beta required for gemini-decision-1)
export const decisionsAi = new GoogleGenAI({
  apiKey: GEMINI_API_KEY || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export function parseJsonFromText<T = any>(rawText: string): T | null {
  if (!rawText) return null;
  let clean = rawText.trim();
  if (clean.startsWith('```json')) clean = clean.slice(7);
  else if (clean.startsWith('```')) clean = clean.slice(3);
  if (clean.endsWith('```')) clean = clean.slice(0, -3);
  clean = clean.trim();

  try {
    return JSON.parse(clean) as T;
  } catch {
    const objMatch = clean.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0]) as T;
      } catch {
        return null;
      }
    }
    const arrMatch = clean.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        return JSON.parse(arrMatch[0]) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Safely resolves redirect URLs (e.g. vertexaisearch grounding redirects) into real target URLs.
 * Enforces SSRF validation on every hop and never returns a Google search URL.
 */
export async function resolveRealUrl(rawUrl: string): Promise<string | null> {
  if (!isSafeExternalUrl(rawUrl)) return null;

  let currentUrl = rawUrl.trim();
  if (!isGoogleSearchOrRedirectUrl(currentUrl)) {
    return currentUrl;
  }

  try {
    for (let hop = 0; hop < 2; hop++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1400);
      try {
        const res = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; AxovaraKnowledgeBot/1.0)',
          },
        });
        clearTimeout(timer);

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          if (!location) break;
          const resolved = new URL(location, currentUrl).toString();
          if (!isSafeExternalUrl(resolved)) return null;
          currentUrl = resolved;
          if (!isGoogleSearchOrRedirectUrl(currentUrl)) {
            return currentUrl;
          }
          continue;
        }

        if (res.ok) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('text/html')) {
            const html = (await res.text()).slice(0, 12000);
            const canonicalMatch =
              html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["'](https?:\/\/[^"']+)["']/i) ||
              html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=(https?:\/\/[^"'\s>]+)/i);
            if (
              canonicalMatch?.[1] &&
              isSafeExternalUrl(canonicalMatch[1]) &&
              !isGoogleSearchOrRedirectUrl(canonicalMatch[1])
            ) {
              return canonicalMatch[1];
            }
          }
        }
        break;
      } catch {
        clearTimeout(timer);
        break;
      }
    }
  } catch {
    // ignore
  }

  return isGoogleSearchOrRedirectUrl(currentUrl) ? null : currentUrl;
}

/**
 * Safely fetches plain text body, hosting page title/description, AND candidate diagrams/figures from a public webpage.
 */
export async function fetchPageDetailsAndFigures(
  rawUrl: string,
  maxImages: number = 10
): Promise<{
  plainText: string;
  pageTitle: string;
  pageDescription: string;
  imageUrls: { imageUrl: string; alt: string; caption?: string }[];
}> {
  if (!isSafeExternalUrl(rawUrl) || isGoogleSearchOrRedirectUrl(rawUrl)) {
    return { plainText: '', pageTitle: '', pageDescription: '', imageUrls: [] };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2600);
  try {
    const res = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html, text/plain, application/xhtml+xml',
        'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return { plainText: '', pageTitle: '', pageDescription: '', imageUrls: [] };
    if (!isSafeExternalUrl(res.url)) return { plainText: '', pageTitle: '', pageDescription: '', imageUrls: [] };

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
      return { plainText: '', pageTitle: '', pageDescription: '', imageUrls: [] };
    }

    const raw = (await res.text()).slice(0, 180000);
    const decodeHtmlText = (s: string) =>
      s
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();

    const ogTitleMatch =
      raw.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      raw.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    const htmlTitleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = decodeHtmlText(htmlTitleMatch?.[1] || ogTitleMatch?.[1] || '').slice(0, 160);

    const descMatch =
      raw.match(/<meta[^>]+(?:name|property)=["'](?:og:description|description)["'][^>]+content=["']([^"']+)["']/i) ||
      raw.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["'](?:og:description|description)["']/i);
    const pageDescription = decodeHtmlText(descMatch?.[1] || '').slice(0, 260);

    const imageUrls: { imageUrl: string; alt: string; caption?: string }[] = [];
    const seenImg = new Set<string>();
    const imgLimit = Math.max(1, Math.min(20, maxImages));

    const tryAddImg = (candidate: string, alt: string, caption?: string) => {
      if (imageUrls.length >= imgLimit) return;
      const cleanedCandidate = candidate.replace(/&amp;/g, '&').trim();
      if (!cleanedCandidate || cleanedCandidate.startsWith('data:')) return;
      try {
        const resolved = new URL(cleanedCandidate, res.url).toString();
        const lower = resolved.toLowerCase();
        if (
          !isSafeExternalUrl(resolved) ||
          seenImg.has(lower) ||
          isNoisyImageUrlOrLabel(resolved, caption || '', alt)
        ) {
          return;
        }
        seenImg.add(lower);
        imageUrls.push({
          imageUrl: resolved,
          alt: decodeHtmlText(alt).slice(0, 180),
          caption: caption ? decodeHtmlText(caption).slice(0, 200) : undefined,
        });
      } catch {
        // ignore invalid image URL
      }
    };

    // 1. Extract <figure> blocks first because they pair <img> directly with <figcaption>
    const figureRegex = /<figure\b[^>]*>([\s\S]{0,4000}?)<\/figure>/gi;
    let figMatch;
    while ((figMatch = figureRegex.exec(raw)) !== null && imageUrls.length < imgLimit) {
      const block = figMatch[1];
      const figcaptionMatch = block.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
      const figCaption = figcaptionMatch ? decodeHtmlText(figcaptionMatch[1]) : '';
      const imgTag = block.match(/<img\b[^>]*>/i)?.[0];
      if (!imgTag) continue;
      const altMatch = imgTag.match(/\balt=["']([^"']*)["']/i);
      const titleMatch = imgTag.match(/\btitle=["']([^"']*)["']/i);
      const dataSrc =
        imgTag.match(/\bdata-original=["']([^"']+)["']/i)?.[1] ||
        imgTag.match(/\bdata-lazy-src=["']([^"']+)["']/i)?.[1] ||
        imgTag.match(/\bdata-src=["']([^"']+)["']/i)?.[1];
      const directSrc = imgTag.match(/\bsrc=["']([^"']+)["']/i)?.[1];
      const chosen = dataSrc || directSrc || '';
      if (!chosen || chosen.startsWith('data:')) continue;
      tryAddImg(chosen, altMatch?.[1] || titleMatch?.[1] || figCaption || '', figCaption || titleMatch?.[1]);
    }

    // 2. Extract <img> candidates (src, data-src, data-lazy-src, data-original, srcset)
    const imgRegex = /<img\b[^>]*>/gi;
    let imgMatch;
    while ((imgMatch = imgRegex.exec(raw)) !== null && imageUrls.length < imgLimit) {
      const tag = imgMatch[0];
      if (/aria-hidden=["']true["']/i.test(tag)) continue;
      // Skip explicit tiny tracking pixels or UI icons by width/height attributes
      const widthMatch = tag.match(/\bwidth=["']?(\d+)/i);
      const heightMatch = tag.match(/\bheight=["']?(\d+)/i);
      if (
        (widthMatch && Number(widthMatch[1]) > 0 && Number(widthMatch[1]) < 72) ||
        (heightMatch && Number(heightMatch[1]) > 0 && Number(heightMatch[1]) < 72)
      ) {
        continue;
      }

      const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
      const titleMatch = tag.match(/\btitle=["']([^"']*)["']/i);
      const alt = altMatch?.[1] || titleMatch?.[1] || '';

      const dataSrc =
        tag.match(/\bdata-original=["']([^"']+)["']/i)?.[1] ||
        tag.match(/\bdata-lazy-src=["']([^"']+)["']/i)?.[1] ||
        tag.match(/\bdata-src=["']([^"']+)["']/i)?.[1];
      const directSrc = tag.match(/\bsrc=["']([^"']+)["']/i)?.[1];
      const srcset = tag.match(/\bsrcset=["']([^"']+)["']/i)?.[1];

      let chosen = dataSrc || directSrc || '';
      if ((!chosen || chosen.startsWith('data:')) && srcset) {
        const candidates = srcset
          .split(',')
          .map((part) => part.trim().split(/\s+/)[0])
          .filter(Boolean);
        if (candidates.length > 0) {
          chosen = candidates[candidates.length - 1];
        }
      }
      if (!chosen || chosen.startsWith('data:')) continue;
      tryAddImg(chosen, alt, titleMatch?.[1]);
    }

    // 3. Fallback to og:image / twitter:image only after body figures/images so topic figures rank first
    const metaImgPatterns = [
      /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image(?::src)?)["'][^>]+content=["']([^"']+)["']/gi,
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image(?::src)?)["']/gi,
    ];
    for (const pat of metaImgPatterns) {
      let m;
      while ((m = pat.exec(raw)) !== null && imageUrls.length < imgLimit) {
        if (m[1]) tryAddImg(m[1], pageTitle || '記事アイキャッチ・図版', pageDescription);
      }
    }

    const cleaned = raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<\/(p|div|h1|h2|h3|h4|li|br|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim();

    return {
      plainText: cleaned.slice(0, 4000),
      pageTitle,
      pageDescription,
      imageUrls,
    };
  } catch {
    clearTimeout(timer);
    return { plainText: '', pageTitle: '', pageDescription: '', imageUrls: [] };
  }
}

export async function fetchPagePlainText(rawUrl: string): Promise<string> {
  const { plainText } = await fetchPageDetailsAndFigures(rawUrl);
  return plainText;
}

export interface DirectWebSource {
  title: string;
  url: string;
  domain: string;
  source: string;
  snippet: string;
  year: string;
  sourceType: 'paper' | 'community' | 'official' | 'benchmark';
}

export function extractCompactKeywords(rawQuery: string): string {
  const cleaned = rawQuery
    .replace(/[？?！!。、,.\n\r「」『』（）()]+/g, ' ')
    .replace(/(?:について|とは|って|を調べて|教えてください|教えて|知りたい|まとめて|わかりやすく|初心者向けに|最新の|動向|解説)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = cleaned.split(' ').filter((w) => w.length >= 2).slice(0, 4);
  return parts.join(' ') || rawQuery.trim().slice(0, 40);
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyUrlAuthority(domain: string): 'official' | 'paper' | 'community' | 'benchmark' {
  const dom = domain.toLowerCase();
  if (
    dom.includes('.go.jp') ||
    dom.includes('.gov') ||
    dom.includes('.edu') ||
    dom.includes('.ac.jp') ||
    dom.startsWith('docs.') ||
    dom.startsWith('developer.') ||
    dom.includes('wikipedia.org') ||
    dom.endsWith('.org')
  ) {
    return 'official';
  }
  return 'benchmark';
}

export async function fetchBingRssItems(
  query: string,
  firstOffset: number = 1,
  lang: SupportedLanguageCode = 'ja'
): Promise<DirectWebSource[]> {
  const clean = String(query || '').trim();
  if (!clean) return [];
  const items: DirectWebSource[] = [];
  try {
    const isAscii = /^[\x00-\x7F]+$/.test(clean);
    const hasKana = /[\u3040-\u309F\u30A0-\u30FF]/.test(clean);
    let localeParam = `setlang=${encodeURIComponent(lang)}`;
    if (isAscii) {
      localeParam = 'setlang=en';
    } else if (lang === 'ja' || hasKana) {
      // Empirically verified: cc=JP&setlang=ja avoids Taiwan IP bias while mkt=ja-JP returns 0 items.
      localeParam = 'cc=JP&setlang=ja';
    }
    const fetchRssWithParam = async (locParam: string): Promise<DirectWebSource[]> => {
      const parsed: DirectWebSource[] = [];
      const url = `https://www.bing.com/search?q=${encodeURIComponent(clean)}&format=rss&first=${Math.max(1, firstOffset)}&${locParam}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3200),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'application/rss+xml, application/xml, text/xml',
        },
      });
      if (!res.ok) return parsed;
      const xml = await res.text();
      const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
      let match;
      while ((match = itemRegex.exec(xml)) !== null) {
        const block = match[1];
        const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
        const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
        const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
        const rawLink = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
        if (!rawLink || !isSafeExternalUrl(rawLink) || isGoogleSearchOrRedirectUrl(rawLink)) {
          continue;
        }
        const dom = extractDomain(rawLink);
        if (dom.includes('bing.com')) continue;
        if ((lang === 'ja' || hasKana) && (dom.endsWith('.tw') || dom.endsWith('.hk') || dom.endsWith('.cn'))) {
          continue;
        }
        const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : dom;
        const snippet = descMatch ? decodeXmlEntities(descMatch[1]) : `${title} (${dom}) に関するWeb情報ページ。`;
        if (!title) continue;
        parsed.push({
          title,
          url: rawLink,
          domain: dom,
          source: dom,
          snippet,
          year: '2026',
          sourceType: classifyUrlAuthority(dom),
        });
      }
      return parsed;
    };

    const initialItems = await fetchRssWithParam(localeParam);
    if (initialItems.length > 0) {
      items.push(...initialItems);
    } else if (localeParam === 'cc=JP&setlang=ja') {
      // Some katakana/scientific queries return 0 items under cc=JP; retry cleanly with setlang=ja
      const retryItems = await fetchRssWithParam('setlang=ja');
      items.push(...retryItems);
    }
  } catch {
    // ignore Bing RSS failure
  }
  return items;
}

function buildRelevanceTokens(queryStr: string): string[] {
  return String(queryStr || '')
    .toLowerCase()
    .split(/[\s,、。・　/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function matchesQueryRelevance(text: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const lower = text.toLowerCase();
  return tokens.some((tok) => lower.includes(tok));
}

/**
 * Fetches direct, non-redirect web articles from open web search & knowledge APIs
 * (Bing RSS multi-page, Wikipedia, OpenAlex, Qiita, Zenn, GitHub, HackerNews, arXiv, Crossref, DuckDuckGo).
 */
export async function fetchDirectWebArticles(
  query: string,
  lang: SupportedLanguageCode = 'ja',
  options?: { page?: number; englishQuery?: string }
): Promise<DirectWebSource[]> {
  const results: DirectWebSource[] = [];
  const seen = new Set<string>();
  const addItem = (item: DirectWebSource) => {
    if (!item.url || seen.has(item.url) || !isSafeExternalUrl(item.url) || isGoogleSearchOrRedirectUrl(item.url)) {
      return;
    }
    seen.add(item.url);
    results.push(item);
  };

  const page = Math.max(1, options?.page || 1);
  const wikiLang = ['ja', 'en', 'zh', 'ko', 'es', 'fr', 'de'].includes(lang) ? lang : 'ja';
  const compactQuery = extractCompactKeywords(query);

  const runBatch = async (q: string) => {
    const bingFirst1 = (page - 1) * 20 + 1;
    const bingFirst2 = (page - 1) * 20 + 11;
    const qTokens = buildRelevanceTokens(q);

    const tasks: Promise<void>[] = [
      // 0. Bing Web Search RSS (2 paginated offsets in parallel for broad real-web coverage)
      (async () => {
        const [p1, p2] = await Promise.all([
          fetchBingRssItems(q, bingFirst1, lang),
          fetchBingRssItems(q, bingFirst2, lang),
        ]);
        for (const item of [...p1, ...p2]) addItem(item);
      })(),

      // 1. Wikipedia (Selected language + English fallback)
      (async () => {
        const srOffset = (page - 1) * 8;
        for (const wl of Array.from(new Set([wikiLang, 'en']))) {
          try {
            const url = `https://${wl}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=10&sroffset=${srOffset}&format=json&utf8=1`;
            const res = await fetch(url, { signal: AbortSignal.timeout(2800) });
            if (!res.ok) continue;
            const data = await res.json();
            for (const row of data.query?.search || []) {
              const pageUrl = `https://${wl}.wikipedia.org/wiki/${encodeURIComponent(String(row.title).replace(/ /g, '_'))}`;
              const snippet = String(row.snippet || '').replace(/<[^>]+>/g, '').trim();
              addItem({
                title: `${row.title} - Wikipedia (${wl.toUpperCase()})`,
                url: pageUrl,
                domain: `${wl}.wikipedia.org`,
                source: `Wikipedia (${wl.toUpperCase()})`,
                snippet: snippet || `${row.title}に関する百科事典的解説および背景知識。`,
                year: '2026',
                sourceType: 'official',
              });
            }
          } catch {}
        }
      })(),

      // 2. OpenAlex Academic & Institutional Literature API
      (async () => {
        try {
          const res = await fetch(
            `https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=10&page=${page}&select=id,doi,title,publication_year,primary_location,abstract_inverted_index`,
            {
              signal: AbortSignal.timeout(3000),
              headers: { 'User-Agent': 'AxovaraResearch/1.0 (mailto:research@axovara.local)' },
            }
          );
          if (!res.ok) return;
          const data = await res.json();
          for (const work of data.results || []) {
            const title = String(work.title || '').replace(/\s+/g, ' ').trim();
            const targetUrl = String(
              work.primary_location?.landing_page_url || work.doi || work.id || ''
            );
            if (!title || !targetUrl) continue;
            const dom = extractDomain(targetUrl);
            const venue = String(work.primary_location?.source?.display_name || 'OpenAlex Academic');
            let abstractText = '';
            if (work.abstract_inverted_index && typeof work.abstract_inverted_index === 'object') {
              const pairs: Array<[number, string]> = [];
              for (const [word, positions] of Object.entries(work.abstract_inverted_index as Record<string, number[]>)) {
                if (Array.isArray(positions)) {
                  for (const pos of positions) {
                    if (pos < 60) pairs.push([pos, word]);
                  }
                }
              }
              pairs.sort((a, b) => a[0] - b[0]);
              abstractText = pairs.map((p) => p[1]).join(' ').slice(0, 260);
            }
            addItem({
              title,
              url: targetUrl,
              domain: dom,
              source: venue,
              snippet: abstractText || `${venue} 収録の学術研究・専門資料（${work.publication_year || 2026}年）。`,
              year: String(work.publication_year || '2026'),
              sourceType: 'paper',
            });
          }
        } catch {}
      })(),

      // 3. Qiita API (relevance-checked to reject fallback timeline items)
      (async () => {
        try {
          const res = await fetch(
            `https://qiita.com/api/v2/items?query=${encodeURIComponent(q)}&per_page=10&page=${page}`,
            { signal: AbortSignal.timeout(2800) }
          );
          if (!res.ok) return;
          const items = await res.json();
          if (Array.isArray(items)) {
            for (const item of items) {
              const titleStr = String(item.title || '');
              const bodySnippet = String(item.body || '')
                .replace(/[#*`>\[\]()]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 260);
              const tagNames = Array.isArray(item.tags) ? item.tags.map((t: any) => t?.name || '').join(' ') : '';
              if (!matchesQueryRelevance(`${titleStr} ${bodySnippet} ${tagNames}`, qTokens)) {
                continue;
              }
              addItem({
                title: titleStr,
                url: String(item.url || ''),
                domain: 'qiita.com',
                source: `Qiita (${item.user?.id || 'Engineer'})`,
                snippet: bodySnippet || `${titleStr} に関する実践記事・技術検証ノート。`,
                year: item.created_at ? String(item.created_at).slice(0, 4) : '2026',
                sourceType: 'community',
              });
            }
          }
        } catch {}
      })(),

      // 4. Zenn API (Technical articles, relevance-checked)
      (async () => {
        try {
          const res = await fetch(
            `https://zenn.dev/api/articles?q=${encodeURIComponent(q)}&order=liked&count=10&page=${page}`,
            { signal: AbortSignal.timeout(2800) }
          );
          if (!res.ok) return;
          const data = await res.json();
          for (const art of data.articles || []) {
            const pathStr = art.path || (art.user?.username && art.slug ? `/${art.user.username}/articles/${art.slug}` : '');
            if (!pathStr) continue;
            const titleStr = String(art.title || '');
            if (!matchesQueryRelevance(titleStr, qTokens)) continue;
            addItem({
              title: titleStr,
              url: `https://zenn.dev${pathStr}`,
              domain: 'zenn.dev',
              source: `Zenn (${art.user?.name || art.user?.username || 'Engineer'})`,
              snippet: `${titleStr}（${art.liked_count ?? 0} likes, ${art.body_letters_count ?? 0}文字）の技術解説記事。`,
              year: art.published_at ? String(art.published_at).slice(0, 4) : '2026',
              sourceType: 'community',
            });
          }
        } catch {}
      })(),

      // 5. GitHub Repositories Search (relevance-checked)
      (async () => {
        try {
          const res = await fetch(
            `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=8&page=${page}`,
            {
              signal: AbortSignal.timeout(2800),
              headers: { 'User-Agent': 'aistudio-build' },
            }
          );
          if (!res.ok) return;
          const data = await res.json();
          for (const repo of data.items || []) {
            const fullName = String(repo.full_name || '');
            const desc = String(repo.description || '');
            if (!matchesQueryRelevance(`${fullName} ${desc}`, qTokens)) continue;
            addItem({
              title: `${fullName} — ${desc ? desc.slice(0, 80) : 'GitHub Repository'}`,
              url: String(repo.html_url || ''),
              domain: 'github.com',
              source: `GitHub (★${repo.stargazers_count ?? 0})`,
              snippet: `${desc || fullName}（言語: ${repo.language || 'Various'}, Stars: ${repo.stargazers_count ?? 0}）`,
              year: repo.updated_at ? String(repo.updated_at).slice(0, 4) : '2026',
              sourceType: 'official',
            });
          }
        } catch {}
      })(),

      // 6. Hacker News Algolia Search
      (async () => {
        try {
          const res = await fetch(
            `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&hitsPerPage=10&page=${page - 1}`,
            { signal: AbortSignal.timeout(2800) }
          );
          if (!res.ok) return;
          const data = await res.json();
          for (const hit of data.hits || []) {
            const targetUrl = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
            const dom = extractDomain(targetUrl);
            const titleStr = String(hit.title || '');
            if (!matchesQueryRelevance(`${titleStr} ${targetUrl}`, qTokens)) continue;
            addItem({
              title: titleStr,
              url: targetUrl,
              domain: dom,
              source: `Hacker News / ${dom}`,
              snippet: `${titleStr}（Points: ${hit.points ?? 0}, Comments: ${hit.num_comments ?? 0}）に関する議論と一次記事。`,
              year: hit.created_at ? String(hit.created_at).slice(0, 4) : '2026',
              sourceType: 'community',
            });
          }
        } catch {}
      })(),

      // 7. arXiv Academic Papers API
      (async () => {
        try {
          const startIdx = (page - 1) * 8;
          const res = await fetch(
            `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&max_results=8&start=${startIdx}`,
            { signal: AbortSignal.timeout(3000) }
          );
          if (!res.ok) return;
          const xml = await res.text();
          const entryRegex =
            /<entry>[\s\S]*?<id>([\s\S]*?)<\/id>[\s\S]*?<published>([\s\S]*?)<\/published>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<summary>([\s\S]*?)<\/summary>[\s\S]*?<\/entry>/g;
          let m;
          while ((m = entryRegex.exec(xml)) !== null) {
            const idUrl = m[1].trim().replace('http://', 'https://');
            const pubYear = m[2].trim().slice(0, 4) || '2026';
            const title = m[3].replace(/\s+/g, ' ').trim();
            const summary = m[4].replace(/\s+/g, ' ').trim().slice(0, 320);
            addItem({
              title,
              url: idUrl,
              domain: 'arxiv.org',
              source: 'arXiv (学術論文)',
              snippet: summary,
              year: pubYear,
              sourceType: 'paper',
            });
          }
        } catch {}
      })(),

      // 8. Crossref Peer-Reviewed Academic Literature API
      (async () => {
        try {
          const offset = (page - 1) * 8;
          const res = await fetch(
            `https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=8&offset=${offset}&select=DOI,URL,title,container-title,published`,
            { signal: AbortSignal.timeout(3000) }
          );
          if (!res.ok) return;
          const data = await res.json();
          for (const item of data.message?.items || []) {
            const rawTitle = Array.isArray(item.title) ? item.title[0] : item.title;
            const targetUrl = String(item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : ''));
            if (!rawTitle || !targetUrl) continue;
            const journal = Array.isArray(item['container-title'])
              ? item['container-title'][0]
              : 'Academic Journal';
            const yearParts = item.published?.['date-parts']?.[0];
            const year = yearParts?.[0] ? String(yearParts[0]) : '2026';
            addItem({
              title: String(rawTitle).replace(/\s+/g, ' ').trim(),
              url: targetUrl,
              domain: extractDomain(targetUrl),
              source: `Crossref / ${journal || 'Paper'}`,
              snippet: `${journal || '学術誌'} 掲載の査読論文・研究文献（DOI: ${item.DOI || targetUrl}）。`,
              year,
              sourceType: 'paper',
            });
          }
        } catch {}
      })(),

      // 9. DuckDuckGo HTML Web Search (Best-effort fast fallback)
      (async () => {
        try {
          const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
          const res = await fetch(ddgUrl, {
            signal: AbortSignal.timeout(1500),
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
              'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
            },
          });
          if (!res.ok || res.status === 202) return;
          const html = await res.text();
          const blockRegex =
            /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>)?/g;
          let match;
          let count = 0;
          while ((match = blockRegex.exec(html)) !== null && count < 12) {
            let href = match[1].replace(/&amp;/g, '&').trim();
            if (href.includes('uddg=')) {
              try {
                const u = new URL(href.startsWith('//') ? `https:${href}` : href, 'https://duckduckgo.com');
                const decoded = u.searchParams.get('uddg');
                if (decoded) href = decoded;
              } catch {}
            } else if (href.startsWith('//')) {
              href = `https:${href}`;
            }
            if (!isSafeExternalUrl(href) || isGoogleSearchOrRedirectUrl(href)) continue;

            const title = match[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
            const snippet = (match[3] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
            if (!title) continue;
            const dom = extractDomain(href);
            addItem({
              title,
              url: href,
              domain: dom,
              source: dom,
              snippet: snippet || `${title} (${dom}) に関するWeb情報ページ。`,
              year: '2026',
              sourceType: classifyUrlAuthority(dom),
            });
            count++;
          }
        } catch {}
      })(),
    ];

    await Promise.allSettled(tasks);
  };

  const parallelRuns: Promise<void>[] = [runBatch(query)];
  const cleanEng = String(options?.englishQuery || '').trim();
  if (cleanEng && cleanEng.toLowerCase() !== query.trim().toLowerCase()) {
    parallelRuns.push(
      (async () => {
        const [bingEng, openAlexEng] = await Promise.all([
          fetchBingRssItems(cleanEng, (page - 1) * 10 + 1, 'en'),
          (async () => {
            try {
              const res = await fetch(
                `https://api.openalex.org/works?search=${encodeURIComponent(cleanEng)}&per-page=8&page=${page}&select=id,doi,title,publication_year,primary_location`,
                { signal: AbortSignal.timeout(2600) }
              );
              if (!res.ok) return [] as DirectWebSource[];
              const data = await res.json();
              return (data.results || [])
                .map((w: any): DirectWebSource | null => {
                  const u = String(w.primary_location?.landing_page_url || w.doi || w.id || '');
                  if (!w.title || !u) return null;
                  const dom = extractDomain(u);
                  return {
                    title: String(w.title),
                    url: u,
                    domain: dom,
                    source: String(w.primary_location?.source?.display_name || dom),
                    snippet: `${w.title} (${w.publication_year || 2026})`,
                    year: String(w.publication_year || '2026'),
                    sourceType: 'paper',
                  };
                })
                .filter(Boolean) as DirectWebSource[];
            } catch {
              return [] as DirectWebSource[];
            }
          })(),
        ]);
        for (const item of [...bingEng, ...openAlexEng]) addItem(item);
      })()
    );
  }

  await Promise.all(parallelRuns);

  // If still relatively sparse and query was long/conversational, run compact keywords too
  if (results.length < 14 && compactQuery && compactQuery !== query.trim()) {
    await runBatch(compactQuery);
  }

  return results;
}

export function getTargetLanguageInstruction(code: SupportedLanguageCode): string {
  const map: Record<SupportedLanguageCode, string> = {
    ja: '日本語 (Japanese)',
    en: 'English',
    zh: '简体中文 (Simplified Chinese)',
    ko: '한국어 (Korean)',
    es: 'Español (Spanish)',
    fr: 'Français (French)',
    de: 'Deutsch (German)',
  };
  return map[code] || '日本語 (Japanese)';
}

let hydrogenQuotaExhaustedUntil = 0;

/**
 * Calls a default-key Gemini model and automatically retries / falls back between
 * `gemini-4-hydrogen` and `gemini-3.5-flash-lite` on 429 quota or 503 demand spikes.
 */
export async function generateContentWithFallback(params: {
  primaryModel?: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  contents: any;
  config?: Record<string, any>;
  primaryTimeoutMs?: number;
}) {
  const now = Date.now();
  const requestedPrimary = params.primaryModel || 'gemini-4-hydrogen';
  const primary =
    requestedPrimary === 'gemini-4-hydrogen' && now < hydrogenQuotaExhaustedUntil
      ? 'gemini-3.5-flash-lite'
      : requestedPrimary;

  const fallback: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite' = 'gemini-3.5-flash-lite';

  const attempts: Array<{ model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'; delayMs: number }> =
    primary === 'gemini-4-hydrogen'
      ? [
          { model: 'gemini-4-hydrogen', delayMs: 0 },
          { model: 'gemini-3.5-flash-lite', delayMs: 250 },
          { model: 'gemini-3.5-flash-lite', delayMs: 1000 },
        ]
      : [
          { model: 'gemini-3.5-flash-lite', delayMs: 0 },
          { model: 'gemini-3.5-flash-lite', delayMs: 500 },
          { model: 'gemini-3.5-flash-lite', delayMs: 1400 },
        ];

  let lastErr: any = null;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt.delayMs));
    }
    const activeModel =
      attempt.model === 'gemini-4-hydrogen' && Date.now() < hydrogenQuotaExhaustedUntil
        ? fallback
        : attempt.model;

    const attemptConfig = { ...(params.config || {}) };
    if (activeModel === 'gemini-3.5-flash-lite') {
      delete attemptConfig.thinkingConfig;
      delete attemptConfig.tools;
    }
    try {
      const reqPromise = ai.models.generateContent({
        model: activeModel,
        contents: params.contents,
        config: attemptConfig,
      });
      if (activeModel === 'gemini-4-hydrogen' && params.primaryTimeoutMs && params.primaryTimeoutMs > 0) {
        return await Promise.race([
          reqPromise,
          new Promise<never>((_resolve, reject) =>
            setTimeout(() => reject(new Error('429_TIMEOUT_FALLBACK')), params.primaryTimeoutMs)
          ),
        ]);
      }
      return await reqPromise;
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      if (
        activeModel === 'gemini-4-hydrogen' &&
        (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) &&
        !msg.includes('429_TIMEOUT_FALLBACK')
      ) {
        hydrogenQuotaExhaustedUntil = Date.now() + 10 * 60 * 1000;
      }
      const isRecoverable =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('quota');
      if (!isRecoverable) {
        throw err;
      }
      console.warn(`[Gemini] ${activeModel} unavailable (${msg.slice(0, 120)}), retrying...`);
    }
  }
  throw lastErr || new Error('Gemini API request failed after retries.');
}

async function runDecisionsWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: any = null;
  for (const delayMs of [0, 600, 1600]) {
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      const retryable =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('UNAVAILABLE');
      if (!retryable) throw err;
    }
  }
  throw lastErr;
}

/**
 * Gemini Decisions API (`gemini-decision-1` via `decisionsAi.decisions.create`)
 * Classifies research intent, geographic relevance for Google Maps Grounding, and expertise level.
 */
export async function classifyResearchWithDecisionApi(params: {
  query: string;
  clarificationsText: string;
}): Promise<{
  needsMapsGrounding: boolean;
  mapsConfidence: number;
  topicDomain: string;
  suggestedLevel: 'beginner' | 'intermediate' | 'expert';
}> {
  if (!hasGeminiKey()) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const inputText = JSON.stringify({
    query: params.query,
    clarifications: params.clarificationsText,
  });

  const result = await runDecisionsWithRetry(() =>
    decisionsAi.decisions.create({
      model: 'gemini-decision-1',
    input: inputText,
    questions: {
      needs_maps_grounding: {
        type: 'noul',
        instructions:
          'Does this research query ask about physical places, geographic regions, cities, local facilities, restaurants, travel, campuses, or location-specific real-world sites where Google Maps data is relevant?',
        criteria: {
          true_description: 'Involves specific geographic places, physical venues, regional facilities, maps, or travel.',
          false_description: 'Purely abstract software, theory, conceptual science, or general non-geographic topic.',
        },
      },
      topic_domain: {
        type: 'choice',
        instructions: 'Which primary domain best describes this research topic?',
        criteria: {
          business: 'Business strategy, economics, markets, or organizations.',
          location: 'Geography, cities, physical facilities, local services, or travel.',
          science: 'Natural science, medicine, physics, or academic research.',
          society: 'Public policy, law, education, culture, or everyday life.',
          technology: 'Software engineering, AI, computing, hardware, or digital infrastructure.',
        },
      },
      expertise_level: {
        type: 'choice',
        instructions: 'Which explanation depth fits the user query and clarification choices?',
        criteria: {
          beginner: 'User asked for basic overview, intuitive explanation, or beginner guidance.',
          expert: 'User asked for papers, specifications, architecture, math, or advanced implementation.',
          intermediate: 'Balanced practical coverage.',
        },
      },
    },
    })
  );

  if (!result.answers) {
    throw new Error('Decisions API returned no answers for intent classification.');
  }

  const mapsAns = result.answers.needs_maps_grounding;
  const domainAns = result.answers.topic_domain;
  const levelAns = result.answers.expertise_level;

  const mapsProb = mapsAns?.type === 'noul' ? mapsAns.noul : 0.05;
  const topicDomain = domainAns?.type === 'choice' ? domainAns.choice : 'technology';
  const suggestedLevel =
    levelAns?.type === 'choice' &&
    (levelAns.choice === 'beginner' || levelAns.choice === 'expert' || levelAns.choice === 'intermediate')
      ? levelAns.choice
      : 'intermediate';

  return {
    needsMapsGrounding: mapsProb >= 0.55,
    mapsConfidence: mapsProb,
    topicDomain,
    suggestedLevel,
  };
}

/**
 * Gemini Decisions API (`gemini-decision-1`) batched rubric scoring & sorting
 * to prioritize authoritative official documentation, government/edu sources, and peer-reviewed papers.
 */
export async function scoreSourcesWithDecisionApi(
  query: string,
  candidates: DirectWebSource[],
  maxItems: number = 12
): Promise<Map<string, { authorityScore: number; isOfficialOrPaper: boolean }>> {
  if (!hasGeminiKey()) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  const scores = new Map<string, { authorityScore: number; isOfficialOrPaper: boolean }>();
  if (candidates.length === 0) return scores;

  const slice = candidates.slice(0, Math.min(Math.max(1, maxItems), 16));
  const rubricCriteria = [
    'Unrelated or low-credibility spam/promo page.',
    'General informal personal blog or forum post.',
    'Reputable encyclopedia, news organization, or established technical platform.',
    'Authoritative official website, government/institutional specification, or peer-reviewed academic paper.',
  ];

  const questions: Record<string, any> = {};
  slice.forEach((cand, idx) => {
    questions[`auth_${idx}`] = {
      type: 'score',
      instructions: `Rate the authority and reliability of candidate index ${idx} ("${cand.title.slice(0, 90)}", domain "${cand.domain}") for researching "${query.slice(0, 80)}".`,
      criteria: rubricCriteria,
    };
    questions[`official_${idx}`] = {
      type: 'noul',
      instructions: `Is candidate index ${idx} ("${cand.domain}") an official site, institutional documentation, encyclopedia, or academic paper?`,
    };
  });

  const payloadSummary = slice.map((c, idx) => ({
    index: idx,
    title: c.title,
    domain: c.domain,
    source: c.source,
    snippet: c.snippet.slice(0, 140),
  }));

  const result = await runDecisionsWithRetry(() =>
    decisionsAi.decisions.create({
      model: 'gemini-decision-1',
      input: JSON.stringify({ query, candidates: payloadSummary }),
      questions,
    })
  );

  if (!result.answers) {
    throw new Error('Decisions API returned no answers for source scoring.');
  }

  slice.forEach((cand, idx) => {
    const scoreAns = result.answers?.[`auth_${idx}`];
    const officialAns = result.answers?.[`official_${idx}`];

    const normalized =
      scoreAns?.type === 'score'
        ? Math.round((scoreAns.score / (rubricCriteria.length - 1)) * 100)
        : 65;
    const isOfficial = officialAns?.type === 'noul' ? officialAns.noul >= 0.55 : false;

    scores.set(cand.url, {
      authorityScore: Math.max(40, Math.min(99, normalized)),
      isOfficialOrPaper: isOfficial,
    });
  });

  return scores;
}

/**
 * Fetches Google Maps Grounding via `gemini-4-hydrogen` + `{ googleMaps: {} }`.
 * Remember: NEVER set responseMimeType or responseSchema alongside googleMaps!
 */
export async function fetchGoogleMapsGrounding(
  query: string,
  latLng?: { latitude: number; longitude: number } | null
): Promise<{ summaryText: string; mapPlaces: MapPlaceLink[] }> {
  if (!hasGeminiKey()) {
    return { summaryText: '', mapPlaces: [] };
  }

  try {
    const config: any = {
      tools: [{ googleMaps: {} }],
    };
    if (latLng && typeof latLng.latitude === 'number' && typeof latLng.longitude === 'number') {
      config.toolConfig = {
        retrievalConfig: {
          latLng: {
            latitude: latLng.latitude,
            longitude: latLng.longitude,
          },
        },
      };
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Find accurate geographic places, institutions, research hubs, or locations related to: "${query}". Summarize key factual details concisely.`,
      config,
    });

    const chunks = (response.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
    const mapPlaces: MapPlaceLink[] = [];
    const seen = new Set<string>();

    for (const c of chunks) {
      const m = c.maps;
      if (!m?.uri || seen.has(m.uri)) continue;
      seen.add(m.uri);
      const snippets = Array.isArray(m.placeAnswerSources?.reviewSnippets)
        ? m.placeAnswerSources.reviewSnippets
            .map((r: any) => r?.content || r?.snippet || '')
            .filter(Boolean)
            .slice(0, 2)
        : [];
      mapPlaces.push({
        title: String(m.title || 'Google Maps Place'),
        uri: String(m.uri),
        reviewSnippets: snippets,
      });
    }

    return {
      summaryText: response.text || '',
      mapPlaces,
    };
  } catch (err: any) {
    console.warn('[GoogleMaps Grounding] Skipped:', err?.message);
    return { summaryText: '', mapPlaces: [] };
  }
}

// ============================================================
// Hourly Accumulation Pool -> Ranking Update -> Buffer Reset
// ============================================================
const INITIAL_GLOBAL_SEED: RecentSearchEntry[] = [
  {
    id: 'rec-1',
    query: 'RAG（検索拡張生成）とGraphRAGの最新比較と実装構成',
    category: 'AIアーキテクチャ',
    searchedAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    hitCount: 142,
    summaryHint: '公式ドキュメントとarXiv論文をもとに導入手順・精度比較を整理',
    mode: 'research',
  },
  {
    id: 'rec-2',
    query: '量子誤り訂正のブレイクスルーと実用化ロードマップ',
    category: '先端科学',
    searchedAt: new Date(Date.now() - 28 * 60 * 1000).toISOString(),
    hitCount: 98,
    summaryHint: '表面符号と論理量子ビットの研究動向を初学者〜専門家別に解説',
    mode: 'research',
  },
  {
    id: 'rec-3',
    query: 'Rust vs Go マイクロサービス選定基準と運用コスト',
    category: 'ソフトウェア設計',
    searchedAt: new Date(Date.now() - 44 * 60 * 1000).toISOString(),
    hitCount: 84,
    summaryHint: 'メモリ安全性・開発速度・レイテンシベンチマークを検証',
    mode: 'research',
  },
  {
    id: 'rec-4',
    query: 'ペロブスカイト太陽電池の国内量産化と設置場所の課題',
    category: 'エネルギー・地域',
    searchedAt: new Date(Date.now() - 55 * 60 * 1000).toISOString(),
    hitCount: 71,
    summaryHint: '公的機関レポートと国内実証拠点マップ情報を統合',
    mode: 'research',
  },
  {
    id: 'rec-5',
    query: 'EU AI Actの最新規制要件と日本企業への影響',
    category: '法規制・ガバナンス',
    searchedAt: new Date(Date.now() - 75 * 60 * 1000).toISOString(),
    hitCount: 63,
    summaryHint: 'EU公式条文と企業コンプライアンス指針の書抜を整理',
    mode: 'research',
  },
];

const recentSearchesStore: {
  lastRefreshedAt: number;
  windowStartedAt: number;
  totalSearches: number;
  resetCount: number;
  bufferEntries: PoolBufferEntry[];
  items: RecentSearchEntry[];
} = {
  lastRefreshedAt: Date.now(),
  windowStartedAt: Date.now(),
  totalSearches: 0,
  resetCount: 0,
  bufferEntries: [],
  items: [...INITIAL_GLOBAL_SEED],
};

export function getServerPoolStats(): GlobalPoolSummary {
  return {
    totalSearches: recentSearchesStore.totalSearches,
    entryCount: recentSearchesStore.bufferEntries.length,
    windowStartedAt: new Date(recentSearchesStore.windowStartedAt).toISOString(),
    nextResetAt: new Date(recentSearchesStore.windowStartedAt + ONE_HOUR_MS).toISOString(),
    resetCount: recentSearchesStore.resetCount,
    source: 'server',
  };
}

export async function rollupAndResetServerPool(): Promise<{
  items: RecentSearchEntry[];
  updatedAt: string;
  nextRefreshAt: string;
  poolStats: GlobalPoolSummary;
}> {
  const now = Date.now();
  let trendingExtras: RecentSearchEntry[] = [];
  try {
    const res = await fetch('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=3', {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const data = await res.json();
      const hits = Array.isArray(data.hits) ? data.hits : [];
      trendingExtras = hits
        .filter((h: any) => Boolean(h?.title))
        .slice(0, 2)
        .map((h: any) => ({
          id: `hn-${h.objectID}`,
          query: String(h.title),
          category: '最新技術トレンド',
          searchedAt: h.created_at || new Date(now - 25 * 60 * 1000).toISOString(),
          hitCount: Math.max(1, Number(h.points || 40)),
          summaryHint: '海外一次記事・開発者コミュニティで注目されている最新トピック',
          mode: 'research' as AppMode,
        }));
    }
  } catch {
    // ignore lightweight hourly refresh network error
  }

  const nextRanked = buildHourlyRankingFromBuffer(
    recentSearchesStore.bufferEntries,
    [...trendingExtras, ...recentSearchesStore.items, ...INITIAL_GLOBAL_SEED],
    8
  );

  // Update ranking & reset accumulated pool for the next 1-hour window
  recentSearchesStore.items = nextRanked;
  recentSearchesStore.bufferEntries = [];
  recentSearchesStore.totalSearches = 0;
  recentSearchesStore.resetCount += 1;
  recentSearchesStore.lastRefreshedAt = now;
  recentSearchesStore.windowStartedAt = now;

  return {
    items: recentSearchesStore.items.slice(0, 8),
    updatedAt: new Date(recentSearchesStore.lastRefreshedAt).toISOString(),
    nextRefreshAt: new Date(recentSearchesStore.windowStartedAt + ONE_HOUR_MS).toISOString(),
    poolStats: getServerPoolStats(),
  };
}

export function recordRecentSearch(
  query: string,
  category: string = 'Web調査',
  summaryHint: string = '公式サイト・論文ベースの構造化レポートを作成',
  mode: AppMode = 'research'
): GlobalPoolSummary {
  const clean = String(query || '').trim();
  if (!clean) return getServerPoolStats();
  const now = Date.now();
  if (now - recentSearchesStore.windowStartedAt >= ONE_HOUR_MS) {
    // Synchronously compute ranking from prior buffer and reset before storing new hour's hit
    recentSearchesStore.items = buildHourlyRankingFromBuffer(
      recentSearchesStore.bufferEntries,
      [...recentSearchesStore.items, ...INITIAL_GLOBAL_SEED],
      8
    );
    recentSearchesStore.bufferEntries = [];
    recentSearchesStore.totalSearches = 0;
    recentSearchesStore.resetCount += 1;
    recentSearchesStore.lastRefreshedAt = now;
    recentSearchesStore.windowStartedAt = now;
  }

  recentSearchesStore.bufferEntries = upsertPoolBufferEntries(
    recentSearchesStore.bufferEntries,
    { query: clean, category, summaryHint, mode, searchedAtMs: now },
    30
  );
  recentSearchesStore.totalSearches += 1;
  return getServerPoolStats();
}

export async function getHourlyRecentSearches(): Promise<{
  items: RecentSearchEntry[];
  updatedAt: string;
  nextRefreshAt: string;
  poolStats: GlobalPoolSummary;
}> {
  const now = Date.now();
  if (now - recentSearchesStore.windowStartedAt >= ONE_HOUR_MS) {
    return rollupAndResetServerPool();
  }

  return {
    items: recentSearchesStore.items.slice(0, 8),
    updatedAt: new Date(recentSearchesStore.lastRefreshedAt).toISOString(),
    nextRefreshAt: new Date(recentSearchesStore.windowStartedAt + ONE_HOUR_MS).toISOString(),
    poolStats: getServerPoolStats(),
  };
}

/**
 * Fetches verified public web images for a query across Openverse, Wikimedia Commons,
 * Wikipedia PageImages & Embedded Article Images, plus scraped web pages (Bing RSS / Google Search Grounding).
 * Captures hosting page title (`sourceTitle`), page description (`sourceDescription`), and figure captions,
 * pre-filtering clutter and ranking a larger candidate pool by relevance.
 */
export async function fetchWebImagesForQuery(
  query: string,
  lang: SupportedLanguageCode = 'ja',
  limit: number = 28,
  options?: {
    page?: number;
    englishQuery?: string;
    addedKeyword?: string;
    excludeUrls?: string[];
    candidatePages?: { url: string; title: string; snippet?: string }[];
    mode?: 'full' | 'focused';
  }
): Promise<PictureItem[]> {
  const clean = String(query || '').trim();
  if (!clean) return [];

  const pageNum = Math.max(1, options?.page || 1);
  const maxCount = Math.max(1, Math.min(80, limit));
  const poolLimit = Math.min(96, Math.max(maxCount * 2, 44));
  const wikiLang = ['ja', 'en', 'zh', 'ko', 'es', 'fr', 'de'].includes(lang) ? lang : 'ja';
  const pool: PictureItem[] = [];
  const seenUrls = new Set<string>(
    (options?.excludeUrls || []).map((u) => String(u || '').trim().toLowerCase()).filter(Boolean)
  );
  let seqCounter = 0;

  const stripHtmlMeta = (raw: string) =>
    String(raw || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();

  const addImage = (item: PictureItem) => {
    if (pool.length >= poolLimit) return;
    const normImg = item.imageUrl.trim();
    const normThumb = (item.thumbnailUrl || item.imageUrl).trim();
    if (!isSafeExternalUrl(normImg) || !isSafeExternalUrl(normThumb)) return;
    const lower = normImg.toLowerCase();
    if (isNoisyImageUrlOrLabel(normImg, item.title, item.caption)) {
      return;
    }
    if (seenUrls.has(lower)) return;
    seenUrls.add(lower);
    pool.push({
      ...item,
      imageUrl: normImg,
      thumbnailUrl: normThumb,
    });
  };

  const fetchOpenverseBatch = async (searchTerm: string) => {
    try {
      const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(searchTerm)}&page_size=24&page=${pageNum}&mature=false`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3400),
        headers: { 'User-Agent': 'AxovaraKnowledgeBot/1.0 (https://github.com/axovara/app; research@axovara.local)' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const items = Array.isArray(data?.results) ? data.results : [];
      for (const it of items) {
        if (pool.length >= poolLimit) break;
        const imageUrl = String(it.url || '').trim();
        const thumbnailUrl = String(it.thumbnail || it.url || '').trim();
        if (!imageUrl) continue;
        if (typeof it.width === 'number' && it.width > 0 && it.width < 120) continue;
        if (typeof it.height === 'number' && it.height > 0 && it.height < 120) continue;
        const landingUrl = String(it.foreign_landing_url || imageUrl);
        const provider = String(it.source || it.provider || 'Openverse');
        const licenseStr = it.license
          ? `${String(it.license).toUpperCase()}${it.license_version ? ` ${it.license_version}` : ''}`
          : undefined;
        const tagNames = Array.isArray(it.tags)
          ? it.tags.map((t: any) => t?.name).filter(Boolean).slice(0, 6).join(', ')
          : '';
        const titleClean = String(it.title || searchTerm).trim() || searchTerm;
        addImage({
          id: `pic-ov-${pageNum}-${seqCounter++}-${Date.now()}`,
          title: titleClean,
          imageUrl,
          thumbnailUrl,
          sourceTitle: `${titleClean} (${provider})`,
          sourceUrl: isSafeExternalUrl(landingUrl) ? landingUrl : imageUrl,
          domain: extractDomain(isSafeExternalUrl(landingUrl) ? landingUrl : imageUrl),
          sourceDescription: tagNames || undefined,
          width: typeof it.width === 'number' ? it.width : undefined,
          height: typeof it.height === 'number' ? it.height : undefined,
          license: licenseStr,
        });
      }
    } catch {
      // ignore Openverse failure
    }
  };

  const fetchCommonsBatch = async (searchTerm: string) => {
    try {
      const offset = (pageNum - 1) * 20;
      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(searchTerm)}&gsrlimit=28&gsroffset=${offset}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=640&format=json&origin=*`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3400),
        headers: { 'User-Agent': 'AxovaraKnowledgeBot/1.0 (https://github.com/axovara/app; research@axovara.local)' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const pages = Object.values((data?.query?.pages || {}) as Record<string, any>);
      for (const page of pages) {
        if (pool.length >= poolLimit) break;
        const ii = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
        if (!ii?.url) continue;
        const mime = String(ii.mime || '').toLowerCase();
        if (!mime.startsWith('image/') || mime.includes('svg') || mime.includes('tiff')) {
          continue;
        }
        if (typeof ii.width === 'number' && ii.width > 0 && ii.width < 120) continue;
        const imageUrl = String(ii.url);
        const thumbnailUrl = String(ii.thumburl || ii.url);
        const rawTitle = String(page.title || 'Wikimedia Image')
          .replace(/^File:/i, '')
          .replace(/\.[a-z0-9]{2,5}$/i, '')
          .replace(/_/g, ' ')
          .trim();
        const descUrl = String(
          ii.descriptionurl ||
            `https://commons.wikimedia.org/wiki/${encodeURIComponent(String(page.title || '').replace(/ /g, '_'))}`
        );
        const licenseRaw = String(ii.extmetadata?.LicenseShortName?.value || '');
        const license = stripHtmlMeta(licenseRaw) || undefined;
        const imgDesc = stripHtmlMeta(ii.extmetadata?.ImageDescription?.value || '').slice(0, 180);
        const categories = stripHtmlMeta(ii.extmetadata?.Categories?.value || '')
          .split('|')
          .slice(0, 4)
          .join(', ');
        addImage({
          id: `pic-commons-${page.pageid || seqCounter++}-${Date.now()}`,
          title: rawTitle || clean,
          imageUrl,
          thumbnailUrl,
          sourceTitle: `${rawTitle || clean} - Wikimedia Commons`,
          sourceUrl: isSafeExternalUrl(descUrl) ? descUrl : 'https://commons.wikimedia.org/',
          domain: 'commons.wikimedia.org',
          sourceDescription: [imgDesc, categories].filter(Boolean).join(' / ').slice(0, 220) || undefined,
          caption: imgDesc || undefined,
          width: typeof ii.width === 'number' ? ii.width : undefined,
          height: typeof ii.height === 'number' ? ii.height : undefined,
          license,
        });
      }
    } catch {
      // ignore timeout/network failure
    }
  };

  const fetchWikipediaPageImages = async (searchTerm: string, wl: string) => {
    try {
      const offset = (pageNum - 1) * 10;
      const url = `https://${wl}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(searchTerm)}&gsrlimit=14&gsroffset=${offset}&prop=pageimages|info|extracts&exintro=1&explaintext=1&exchars=180&piprop=thumbnail|original&pithumbsize=640&inprop=url&format=json&origin=*`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3200),
        headers: { 'User-Agent': 'AxovaraKnowledgeBot/1.0 (https://github.com/axovara/app; research@axovara.local)' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const pages = Object.values((data?.query?.pages || {}) as Record<string, any>);
      for (const page of pages) {
        if (pool.length >= poolLimit) break;
        const orig = page?.original?.source;
        const thumb = page?.thumbnail?.source;
        const chosenFull = String(orig || thumb || '');
        const chosenThumb = String(thumb || orig || '');
        if (!chosenFull || chosenFull.toLowerCase().endsWith('.svg')) continue;
        const pageTitle = String(page.title || clean);
        const pageUrl = String(
          page.fullurl ||
            `https://${wl}.wikipedia.org/wiki/${encodeURIComponent(pageTitle.replace(/ /g, '_'))}`
        );
        const extract = stripHtmlMeta(page.extract || '').slice(0, 180);
        addImage({
          id: `pic-wiki-${wl}-${page.pageid || seqCounter++}-${Date.now()}`,
          title: pageTitle,
          imageUrl: chosenFull,
          thumbnailUrl: chosenThumb,
          sourceTitle: `${pageTitle} - Wikipedia (${wl.toUpperCase()})`,
          sourceUrl: isSafeExternalUrl(pageUrl) ? pageUrl : `https://${wl}.wikipedia.org/`,
          domain: `${wl}.wikipedia.org`,
          sourceDescription: extract || undefined,
          width: typeof page?.original?.width === 'number' ? page.original.width : page?.thumbnail?.width,
          height: typeof page?.original?.height === 'number' ? page.original.height : page?.thumbnail?.height,
        });
      }
    } catch {
      // ignore timeout/network failure
    }
  };

  const fetchWikipediaEmbeddedImages = async (searchTerm: string, wl: string) => {
    try {
      const offset = (pageNum - 1) * 5;
      const searchUrl = `https://${wl}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(searchTerm)}&gsrlimit=6&gsroffset=${offset}&prop=images|info|extracts&exintro=1&explaintext=1&exchars=160&imlimit=12&inprop=url&format=json&origin=*`;
      const res = await fetch(searchUrl, {
        signal: AbortSignal.timeout(3200),
        headers: { 'User-Agent': 'AxovaraKnowledgeBot/1.0 (https://github.com/axovara/app; research@axovara.local)' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const pages = Object.values((data?.query?.pages || {}) as Record<string, any>);
      const fileToPage = new Map<string, { title: string; url: string; extract: string }>();
      const fileNames: string[] = [];

      for (const page of pages) {
        const pageTitle = String(page.title || clean);
        const pageUrl = String(
          page.fullurl ||
            `https://${wl}.wikipedia.org/wiki/${encodeURIComponent(pageTitle.replace(/ /g, '_'))}`
        );
        const pageExtract = stripHtmlMeta(page.extract || '').slice(0, 160);
        for (const im of Array.isArray(page.images) ? page.images : []) {
          const fname = String(im?.title || '');
          const lower = fname.toLowerCase();
          if (!fname || isNoisyImageUrlOrLabel(lower)) {
            continue;
          }
          if (!fileToPage.has(fname)) {
            fileToPage.set(fname, { title: pageTitle, url: pageUrl, extract: pageExtract });
            fileNames.push(fname);
          }
          if (fileNames.length >= 26) break;
        }
        if (fileNames.length >= 26) break;
      }

      if (fileNames.length === 0) return;

      const infoUrl = `https://${wl}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(fileNames.join('|'))}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=640&format=json&origin=*`;
      const infoRes = await fetch(infoUrl, {
        signal: AbortSignal.timeout(3200),
        headers: { 'User-Agent': 'AxovaraKnowledgeBot/1.0 (https://github.com/axovara/app; research@axovara.local)' },
      });
      if (!infoRes.ok) return;
      const infoData = await infoRes.json();
      const infoPages = Object.values((infoData?.query?.pages || {}) as Record<string, any>);

      for (const p of infoPages) {
        if (pool.length >= poolLimit) break;
        const ii = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
        if (!ii?.url) continue;
        const mime = String(ii.mime || '').toLowerCase();
        if (!mime.startsWith('image/') || mime.includes('svg') || mime.includes('tiff')) continue;
        if (typeof ii.width === 'number' && ii.width > 0 && ii.width < 120) continue;
        const originPage = fileToPage.get(String(p.title || ''));
        const cleanTitle = String(p.title || originPage?.title || clean)
          .replace(/^File:/i, '')
          .replace(/^ファイル:/i, '')
          .replace(/\.[a-z0-9]{2,5}$/i, '')
          .replace(/_/g, ' ')
          .trim();
        const imgDesc = stripHtmlMeta(ii.extmetadata?.ImageDescription?.value || '').slice(0, 160);
        addImage({
          id: `pic-wikiemb-${wl}-${p.pageid || seqCounter++}-${Date.now()}`,
          title: cleanTitle || originPage?.title || clean,
          imageUrl: String(ii.url),
          thumbnailUrl: String(ii.thumburl || ii.url),
          sourceTitle: originPage?.title
            ? `${originPage.title} - Wikipedia (${wl.toUpperCase()})`
            : `Wikipedia (${wl.toUpperCase()})`,
          sourceUrl: originPage?.url && isSafeExternalUrl(originPage.url) ? originPage.url : `https://${wl}.wikipedia.org/`,
          domain: `${wl}.wikipedia.org`,
          sourceDescription: originPage?.extract || imgDesc || undefined,
          caption: imgDesc || undefined,
          width: typeof ii.width === 'number' ? ii.width : undefined,
          height: typeof ii.height === 'number' ? ii.height : undefined,
        });
      }
    } catch {
      // ignore timeout/network failure
    }
  };

  const fetchScrapedWebImages = async (
    searchTerm: string,
    seedPages: { url: string; title: string; snippet?: string }[]
  ) => {
    try {
      const targetPages: { url: string; title: string; snippet?: string }[] = [...seedPages];
      if (targetPages.length < 8) {
        const bingItems = await fetchBingRssItems(searchTerm, (pageNum - 1) * 10 + 1, lang);
        for (const b of bingItems) {
          if (!targetPages.some((p) => p.url === b.url)) {
            targetPages.push({ url: b.url, title: b.title, snippet: b.snippet });
          }
          if (targetPages.length >= 10) break;
        }
      }

      const scraped = await Promise.all(
        targetPages.slice(0, 9).map(async (pg) => {
          const details = await fetchPageDetailsAndFigures(pg.url, 6);
          return { pg, details };
        })
      );

      for (const entry of scraped) {
        const resolvedPageTitle = entry.details.pageTitle || entry.pg.title || extractDomain(entry.pg.url);
        const resolvedPageDesc = entry.details.pageDescription || entry.pg.snippet || '';
        const dom = extractDomain(entry.pg.url);
        for (const img of entry.details.imageUrls.slice(0, 5)) {
          if (pool.length >= poolLimit) break;
          const meaningfulAlt =
            img.caption ||
            (img.alt && img.alt !== '記事アイキャッチ・図版' && img.alt !== 'Web資料内の図版' ? img.alt : '');
          addImage({
            id: `pic-web-${seqCounter++}-${Date.now()}`,
            title: meaningfulAlt || resolvedPageTitle || searchTerm,
            imageUrl: img.imageUrl,
            thumbnailUrl: img.imageUrl,
            sourceTitle: resolvedPageTitle,
            sourceUrl: entry.pg.url,
            domain: dom,
            sourceDescription: resolvedPageDesc ? resolvedPageDesc.slice(0, 220) : undefined,
            caption: img.caption || (img.alt && img.alt !== resolvedPageTitle ? img.alt : undefined),
          });
        }
      }
    } catch {
      // ignore web image scrape errors
    }
  };

  const cleanEng = String(options?.englishQuery || '').trim();
  const hasDistinctEng = Boolean(cleanEng && cleanEng.toLowerCase() !== clean.toLowerCase());
  const isFocused = options?.mode === 'focused';

  const tasks: Promise<void>[] = [
    fetchScrapedWebImages(clean, options?.candidatePages || []),
    fetchWikipediaPageImages(clean, wikiLang),
    fetchCommonsBatch(hasDistinctEng ? cleanEng : clean),
  ];

  if (!isFocused) {
    tasks.push(
      fetchWikipediaEmbeddedImages(clean, wikiLang),
      fetchOpenverseBatch(clean)
    );
    if (wikiLang !== 'en' && !hasDistinctEng) {
      tasks.push(fetchWikipediaPageImages(clean, 'en'));
    }
    if (hasDistinctEng) {
      tasks.push(
        fetchWikipediaPageImages(cleanEng, 'en'),
        fetchWikipediaEmbeddedImages(cleanEng, 'en'),
        fetchCommonsBatch(clean),
        fetchOpenverseBatch(cleanEng)
      );
    }
  }

  await Promise.allSettled(tasks);

  if (pool.length < Math.min(8, maxCount)) {
    const compact = extractCompactKeywords(clean);
    if (compact && compact.toLowerCase() !== clean.toLowerCase()) {
      await Promise.allSettled([
        fetchWikipediaPageImages(compact, wikiLang),
        fetchWikipediaPageImages(compact, 'en'),
        fetchCommonsBatch(compact),
        fetchOpenverseBatch(compact),
      ]);
    }
  }

  const ranked = pool
    .map((item) => ({
      item,
      score: computeHeuristicImageRelevance(item, clean, options?.addedKeyword, options?.englishQuery),
    }))
    .sort((a, b) => b.score - a.score)
    .map(({ item, score }) => ({ ...item, relevanceScore: score }));

  return ranked.slice(0, maxCount);
}

export interface DictionaryGroundingSource {
  title: string;
  url: string;
  domain: string;
  excerpt: string;
  phoneticHint?: string;
  examplesHint?: string[];
}

/**
 * Fetches dictionary, pronunciation, usage example, and encyclopedia grounding
 * from open reference APIs (Free Dictionary API, Jisho, Wiktionary, Wikipedia).
 */
export async function fetchDictionaryAndEncyclopediaGrounding(
  query: string,
  lang: SupportedLanguageCode = 'ja'
): Promise<DictionaryGroundingSource[]> {
  const clean = String(query || '').trim();
  if (!clean) return [];

  const wikiLang = ['ja', 'en', 'zh', 'ko', 'es', 'fr', 'de'].includes(lang) ? lang : 'ja';
  const sources: DictionaryGroundingSource[] = [];
  const seenUrls = new Set<string>();

  const addSource = (item: DictionaryGroundingSource) => {
    if (!item.url || !isSafeExternalUrl(item.url) || isGoogleSearchOrRedirectUrl(item.url)) return;
    const key = item.url.toLowerCase();
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    sources.push(item);
  };

  const isAsciiWord = /^[a-zA-Z0-9\s\-']+$/.test(clean);
  const firstAsciiToken = clean.split(/\s+/)[0] || clean;

  const tasks: Promise<void>[] = [
    // 1. Free Dictionary API (English IPA phonetics, definitions, examples)
    (async () => {
      if (!isAsciiWord) return;
      try {
        const res = await fetch(
          `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(firstAsciiToken)}`,
          { signal: AbortSignal.timeout(2400) }
        );
        if (!res.ok) return;
        const data = await res.json();
        const entry = Array.isArray(data) ? data[0] : null;
        if (!entry) return;
        const phoneticHint =
          String(entry.phonetic || '').trim() ||
          String(
            (Array.isArray(entry.phonetics) ? entry.phonetics : []).find((p: any) => p?.text)?.text || ''
          ).trim() ||
          undefined;
        const defs: string[] = [];
        const examplesHint: string[] = [];
        for (const m of Array.isArray(entry.meanings) ? entry.meanings : []) {
          for (const d of Array.isArray(m.definitions) ? m.definitions.slice(0, 2) : []) {
            if (d.definition) defs.push(`(${m.partOfSpeech || 'term'}) ${d.definition}`);
            if (d.example && examplesHint.length < 3) examplesHint.push(String(d.example));
          }
        }
        const sourceUrl =
          Array.isArray(entry.sourceUrls) && entry.sourceUrls[0] && isSafeExternalUrl(entry.sourceUrls[0])
            ? String(entry.sourceUrls[0])
            : `https://en.wiktionary.org/wiki/${encodeURIComponent(firstAsciiToken.toLowerCase())}`;
        addSource({
          title: `${entry.word || clean} - Free Dictionary / Wiktionary`,
          url: sourceUrl,
          domain: extractDomain(sourceUrl),
          excerpt: defs.slice(0, 3).join(' / ') || `${clean} dictionary definition`,
          phoneticHint,
          examplesHint,
        });
      } catch {
        // ignore network/lookup errors
      }
    })(),

    // 2. Jisho Dictionary API (Japanese <-> English readings and meanings)
    (async () => {
      try {
        const res = await fetch(
          `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(clean)}`,
          { signal: AbortSignal.timeout(2500) }
        );
        if (!res.ok) return;
        const data = await res.json();
        const hit = Array.isArray(data?.data) ? data.data[0] : null;
        if (!hit) return;
        const jp = Array.isArray(hit.japanese) ? hit.japanese[0] : null;
        const reading = String(jp?.reading || jp?.word || '').trim();
        const senses = (Array.isArray(hit.senses) ? hit.senses : [])
          .slice(0, 3)
          .map((s: any) => (Array.isArray(s.english_definitions) ? s.english_definitions.join(', ') : ''))
          .filter(Boolean)
          .join(' / ');
        const slug = String(hit.slug || clean);
        addSource({
          title: `${jp?.word || reading || clean} - Jisho.org`,
          url: `https://jisho.org/word/${encodeURIComponent(slug)}`,
          domain: 'jisho.org',
          excerpt: senses || `${clean} の辞書エントリ`,
          phoneticHint: reading ? `/${reading}/` : undefined,
        });
      } catch {
        // ignore
      }
    })(),

    // 3. Wiktionary search (selected language + English)
    (async () => {
      for (const wl of Array.from(new Set([wikiLang, 'en']))) {
        try {
          const res = await fetch(
            `https://${wl}.wiktionary.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(clean)}&srlimit=2&format=json&utf8=1`,
            { signal: AbortSignal.timeout(2400) }
          );
          if (!res.ok) continue;
          const data = await res.json();
          for (const row of data?.query?.search || []) {
            const title = String(row.title || clean);
            const snippet = String(row.snippet || '').replace(/<[^>]+>/g, '').trim();
            addSource({
              title: `${title} - Wiktionary (${wl.toUpperCase()})`,
              url: `https://${wl}.wiktionary.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
              domain: `${wl}.wiktionary.org`,
              excerpt: snippet || `${title} の語義・用例`,
            });
          }
        } catch {
          // ignore
        }
      }
    })(),

    // 4. Wikipedia encyclopedia grounding (selected language + English fallback)
    (async () => {
      for (const wl of Array.from(new Set([wikiLang, 'en']))) {
        try {
          const res = await fetch(
            `https://${wl}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(clean)}&srlimit=2&format=json&utf8=1`,
            { signal: AbortSignal.timeout(2400) }
          );
          if (!res.ok) continue;
          const data = await res.json();
          for (const row of data?.query?.search || []) {
            const title = String(row.title || clean);
            const snippet = String(row.snippet || '').replace(/<[^>]+>/g, '').trim();
            addSource({
              title: `${title} - Wikipedia (${wl.toUpperCase()})`,
              url: `https://${wl}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
              domain: `${wl}.wikipedia.org`,
              excerpt: snippet || `${title} の百科事典的解説`,
            });
          }
        } catch {
          // ignore
        }
      }
    })(),
  ];

  await Promise.all(tasks);
  return sources.slice(0, 8);
}

/**
 * Uses Gemini to analyze candidate hosting page titles, domains, and snippets BEFORE scraping images,
 * selecting pages most likely to host accurate photos, diagrams, figures, and authoritative visual references.
 */
export async function selectRelevantVisualPagesWithGemini(params: {
  query: string;
  addedKeywords?: string[];
  pages: { url: string; title: string; snippet?: string }[];
  maxPages?: number;
}): Promise<{ url: string; title: string; snippet?: string }[]> {
  const uniquePages: { url: string; title: string; snippet?: string }[] = [];
  const seen = new Set<string>();
  for (const p of params.pages) {
    if (!p?.url || !isSafeExternalUrl(p.url) || isGoogleSearchOrRedirectUrl(p.url)) continue;
    const key = p.url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniquePages.push(p);
  }
  const maxPages = Math.max(1, params.maxPages ?? 12);
  if (uniquePages.length <= 2 || !hasGeminiKey()) {
    return uniquePages.slice(0, maxPages);
  }

  const candidatesSlice = uniquePages.slice(0, 24).map((p, idx) => ({
    idx,
    pageTitle: String(p.title || '').slice(0, 110),
    domain: extractDomain(p.url),
    snippet: String(p.snippet || '').slice(0, 140),
  }));

  try {
    const aiRes = await Promise.race([
      generateContentWithFallback({
        primaryModel: 'gemini-3.5-flash-lite',
        contents: `あなたは視覚資料・画像検索のWebページ選定AIです。
検索テーマ「${params.query}」${params.addedKeywords?.length ? `（関連タブ: ${params.addedKeywords.join(', ')}）` : ''} に合致する写真・図解・解説図・公式資料が掲載されている可能性が高いWebページを、**掲載ページ名（pageTitle）・ドメイン・概要**から分析して選んでください。

除外すべきページ:
- 同音異義語・無関係なテーマのページ
- テキストのみの辞書ページ、ログイン必須ページ、広告・まとめスパム、無関係なECサイト

候補ページ:
${JSON.stringify(candidatesSlice)}

選択したページのインデックス番号を関連性が高い順に JSON {"selectedIndices": [0, 3, ...]} で返してください（最大 ${maxPages} 件）。`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              selectedIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
            },
            required: ['selectedIndices'],
          },
        },
      }),
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error('Visual page selection timeout')), 4200)
      ),
    ]);

    const parsed = parseJsonFromText<{ selectedIndices?: number[] }>(aiRes.text || '');
    if (Array.isArray(parsed?.selectedIndices) && parsed.selectedIndices.length > 0) {
      const picked: { url: string; title: string; snippet?: string }[] = [];
      for (const idx of parsed.selectedIndices) {
        if (typeof idx === 'number' && uniquePages[idx] && !picked.some((x) => x.url === uniquePages[idx].url)) {
          picked.push(uniquePages[idx]);
          if (picked.length >= maxPages) break;
        }
      }
      if (picked.length > 0) return picked;
    }
  } catch {
    // Fall back safely to input order
  }

  return uniquePages.slice(0, maxPages);
}

/**
 * Uses Gemini to inspect a batch of candidate images by their hosting page title (`sourceTitle`),
 * page description (`sourceDescription`), figure caption, and domain, filtering out unrelated
 * images and ranking the most relevant ones with clean localized titles.
 */
export async function filterAndRankImagesWithGemini(params: {
  query: string;
  addedKeyword?: string;
  englishQuery?: string;
  targetLanguage: SupportedLanguageCode;
  images: PictureItem[];
  maxResults?: number;
  minScore?: number;
}): Promise<PictureItem[]> {
  const { query, addedKeyword, englishQuery, targetLanguage, images, maxResults = 28, minScore = 50 } = params;
  if (images.length === 0) return [];
  if (!hasGeminiKey()) {
    return applyGeminiImageJudgments(images, [], {
      query,
      addedKeyword,
      extraMatchQuery: englishQuery,
      minScore,
      maxResults,
    });
  }

  const langLabel = getTargetLanguageInstruction(targetLanguage);
  const candidates = [...images]
    .sort(
      (a, b) =>
        computeHeuristicImageRelevance(b, query, addedKeyword, englishQuery) -
        computeHeuristicImageRelevance(a, query, addedKeyword, englishQuery)
    )
    .slice(0, 32);

  const payload = candidates.map((img) => ({
    id: img.id,
    imageTitle: String(img.title || '').slice(0, 75),
    pageTitle: String(img.sourceTitle || '').slice(0, 95),
    pageDescription: String(img.sourceDescription || img.caption || '').slice(0, 100),
    domain: img.domain,
  }));

  try {
    const aiRes = await Promise.race([
      generateContentWithFallback({
        primaryModel: 'gemini-3.5-flash-lite',
        contents: `あなたは高精度な画像関連性判定AIです。
検索語「${query}」${addedKeyword ? `（絞り込みキーワード:「${addedKeyword}」）` : ''} に対して、各候補画像の**掲載ページ名（pageTitle）・ページ概要（pageDescription）・画像タイトル（imageTitle）・ドメイン**を総合分析し、本当に関連性が高い画像だけを残してください。

【判定基準】
- relevant: 主題「${query}」${addedKeyword ? `および「${addedKeyword}」の文脈` : ''}に実際に合致する写真・図解・資料画像であれば true。無関係な人物・風景・同音異義語・汎用背景・バナーや装飾、および ${langLabel}・英語以外の読めない言語ラベル付き図解（例: -jv, -hy, -Ar, -bn, -ta, -ru 等）は false または低スコア。
- score: 関連度スコア 0〜100（90+: 掲載ページも画像も完全一致 / 70-89: 関連高い / 50-69: 関連あり / 49以下: 関連薄い・除外）
- cleanTitle: ${langLabel} で簡潔・自然な画像タイトル（元のファイル名や "IMG_1234" 等なら分かりやすく整える、最大28文字）
- reason: どの掲載ページのどういう画像かの簡潔な理由（${langLabel}、最大24文字）

候補一覧:
${JSON.stringify(payload)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              judgments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    relevant: { type: Type.BOOLEAN },
                    score: { type: Type.INTEGER },
                    cleanTitle: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ['id', 'relevant', 'score'],
                },
              },
            },
            required: ['judgments'],
          },
        },
      }),
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error('Image relevance filter timeout')), 9500)
      ),
    ]);

    const parsed = parseJsonFromText<{ judgments?: GeminiImageJudgment[] }>(aiRes.text || '');
    const judgments = Array.isArray(parsed?.judgments) ? parsed.judgments : [];
    if (judgments.length > 0) {
      const filtered = applyGeminiImageJudgments(candidates, judgments, {
        query,
        addedKeyword,
        extraMatchQuery: englishQuery,
        minScore,
        maxResults,
      });
      if (filtered.length > 0) {
        return filtered;
      }
    }
  } catch (err: any) {
    console.warn('[FilterImages] Gemini filter fallback:', err?.message);
  }

  return applyGeminiImageJudgments(images, [], {
    query,
    addedKeyword,
    extraMatchQuery: englishQuery,
    minScore,
    maxResults,
  });
}

/**
 * Analyzes a pooled set of candidate images across the base topic and all "+1 keyword" tabs
 * using Gemini (inspecting hosting page title, description, caption, and image title),
 * removing off-topic clutter and classifying each relevant image into the matching tabs.
 */
export async function classifyPicturePoolAcrossTabsWithGemini(params: {
  baseQuery: string;
  englishBaseQuery?: string;
  tabs: { id: string; addedKeyword: string; query: string }[];
  poolImages: PictureItem[];
  targetLanguage: SupportedLanguageCode;
}): Promise<GeminiImageJudgment[]> {
  const { baseQuery, englishBaseQuery, tabs, poolImages, targetLanguage } = params;
  if (poolImages.length === 0 || !hasGeminiKey()) return [];

  const langLabel = getTargetLanguageInstruction(targetLanguage);
  const tabSummary = tabs.map((t) => ({
    tabId: t.id,
    meaning: t.addedKeyword ? `${baseQuery} + ${t.addedKeyword}` : `${baseQuery}（総合・代表）`,
  }));

  // Pre-sort pool by bilingual heuristic relevance and inspect up to 72 candidates in 3 fast parallel chunks of 24
  const rankedPool = [...poolImages]
    .sort(
      (a, b) =>
        computeHeuristicImageRelevance(b, baseQuery, undefined, englishBaseQuery) -
        computeHeuristicImageRelevance(a, baseQuery, undefined, englishBaseQuery)
    )
    .slice(0, 72);

  const chunks: PictureItem[][] = [];
  for (let i = 0; i < rankedPool.length; i += 24) {
    chunks.push(rankedPool.slice(i, i + 24));
  }

  const chunkResults = await Promise.all(
    chunks.map(async (chunk, chunkIdx) => {
      const payload = chunk.map((img) => ({
        id: img.id,
        imageTitle: String(img.title || '').slice(0, 70),
        pageTitle: String(img.sourceTitle || '').slice(0, 90),
        pageDescription: String(img.sourceDescription || img.caption || '').slice(0, 95),
        domain: img.domain,
      }));

      try {
        const aiRes = await Promise.race([
          generateContentWithFallback({
            primaryModel: 'gemini-3.5-flash-lite',
            contents: `あなたは画像キュレーション＆分類AIです。
基本検索テーマ「${baseQuery}」${englishBaseQuery ? `（英語: ${englishBaseQuery}）` : ''} および以下の分類タブ一覧に対し、候補画像の**掲載ページ名（pageTitle）・概要（pageDescription）・画像タイトル（imageTitle）・ドメイン**を分析して、無関係な画像を除外し、適切なタブへ分類してください。

【タブ一覧】:
${JSON.stringify(tabSummary)}

【ルール】:
1. 主題「${baseQuery}」と無関係な画像（同音異義語、無関係な人物・食べ物・記事サムネ、汎用素材アイコン等）、および ${langLabel}・英語以外の読めない他言語ラベル付き図解（-jv, -hy, -Ar, -bn, -ta, -ru 等）は relevant: false, score: 0-35 とする。
2. relevant: true の画像は assignedTabIds に合致する tabId を1つ以上指定（基本タブ "tab-base" に加えて、意味が合うサブタブ "tab-1" 等を含める）。
3. cleanTitle: ${langLabel} で自然なタイトル（最大26文字）。
4. reason: 掲載ページ内容に基づく簡潔な根拠（${langLabel}、最大22文字）。

候補画像:
${JSON.stringify(payload)}`,
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  judgments: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        relevant: { type: Type.BOOLEAN },
                        score: { type: Type.INTEGER },
                        assignedTabIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                        cleanTitle: { type: Type.STRING },
                        reason: { type: Type.STRING },
                      },
                      required: ['id', 'relevant', 'score', 'assignedTabIds'],
                    },
                  },
                },
                required: ['judgments'],
              },
            },
          }),
          new Promise<never>((_resolve, reject) =>
            setTimeout(() => reject(new Error(`Picture pool classification timeout (chunk ${chunkIdx})`)), 12000)
          ),
        ]);

        const parsed = parseJsonFromText<{ judgments?: GeminiImageJudgment[] }>(aiRes.text || '');
        return Array.isArray(parsed?.judgments) ? parsed.judgments : [];
      } catch (err: any) {
        console.warn(`[ClassifyPictures] Chunk ${chunkIdx} fallback:`, err?.message);
        return [] as GeminiImageJudgment[];
      }
    })
  );

  return chunkResults.flat();
}

