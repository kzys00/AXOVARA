import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import { extractDomain, isGoogleSearchOrRedirectUrl, isSafeExternalUrl } from '../src/utils/linkUtils.ts';
import type {
  MapPlaceLink,
  PictureItem,
  RecentSearchEntry,
  SupportedLanguageCode,
} from '../src/types/search.ts';
import { ONE_HOUR_MS } from '../src/utils/researchHelpers.ts';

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
 * Safely fetches plain text body AND candidate diagrams/figures from a public webpage.
 */
export async function fetchPageDetailsAndFigures(rawUrl: string): Promise<{
  plainText: string;
  imageUrls: { imageUrl: string; alt: string }[];
}> {
  if (!isSafeExternalUrl(rawUrl) || isGoogleSearchOrRedirectUrl(rawUrl)) {
    return { plainText: '', imageUrls: [] };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const res = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AxovaraReader/1.0)',
        Accept: 'text/html, text/plain, application/xhtml+xml',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return { plainText: '', imageUrls: [] };
    if (!isSafeExternalUrl(res.url)) return { plainText: '', imageUrls: [] };

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
      return { plainText: '', imageUrls: [] };
    }

    const raw = (await res.text()).slice(0, 140000);
    const imageUrls: { imageUrl: string; alt: string }[] = [];
    const seenImg = new Set<string>();

    const tryAddImg = (candidate: string, alt: string) => {
      try {
        const resolved = new URL(candidate, res.url).toString();
        const lower = resolved.toLowerCase();
        if (
          !isSafeExternalUrl(resolved) ||
          seenImg.has(resolved) ||
          lower.includes('favicon') ||
          lower.includes('logo') ||
          lower.includes('avatar') ||
          lower.includes('icon') ||
          lower.includes('badge') ||
          lower.includes('pixel') ||
          lower.endsWith('.ico')
        ) {
          return;
        }
        seenImg.add(resolved);
        imageUrls.push({ imageUrl: resolved, alt: alt.trim() });
      } catch {
        // ignore invalid image URL
      }
    };

    // Extract Wikimedia / article diagram images and og:image
    const ogMatch = raw.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    if (ogMatch?.[1]) {
      tryAddImg(ogMatch[1], '記事アイキャッチ・図版');
    }

    const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
    let imgMatch;
    while ((imgMatch = imgRegex.exec(raw)) !== null && imageUrls.length < 4) {
      const tag = imgMatch[0];
      const src = imgMatch[1];
      if (src.startsWith('data:')) continue;
      const altMatch = tag.match(/alt=["']([^"']*)["']/i);
      const alt = altMatch?.[1] || 'Web資料内の図版';
      if (
        src.toLowerCase().includes('.png') ||
        src.toLowerCase().includes('.jpg') ||
        src.toLowerCase().includes('.jpeg') ||
        src.toLowerCase().includes('.webp') ||
        src.toLowerCase().includes('upload.wikimedia.org')
      ) {
        tryAddImg(src, alt);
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
      imageUrls,
    };
  } catch {
    clearTimeout(timer);
    return { plainText: '', imageUrls: [] };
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

/**
 * Fetches direct, non-redirect web articles from open web knowledge APIs
 * (Wikipedia, Qiita, Zenn, GitHub, HackerNews, arXiv, Crossref, DuckDuckGo).
 */
export async function fetchDirectWebArticles(
  query: string,
  lang: SupportedLanguageCode = 'ja'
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

  const wikiLang = ['ja', 'en', 'zh', 'ko', 'es', 'fr', 'de'].includes(lang) ? lang : 'ja';
  const compactQuery = extractCompactKeywords(query);

  const runBatch = async (q: string) => {
    const tasks: Promise<void>[] = [
      // 1. Wikipedia (Selected language + English fallback)
      (async () => {
        for (const wl of Array.from(new Set([wikiLang, 'en']))) {
          try {
            const url = `https://${wl}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=6&format=json&utf8=1`;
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

      // 2. Qiita API
      (async () => {
        try {
          const res = await fetch(
            `https://qiita.com/api/v2/items?query=${encodeURIComponent(q)}&per_page=8`,
            { signal: AbortSignal.timeout(2800) }
          );
          if (!res.ok) return;
          const items = await res.json();
          if (Array.isArray(items)) {
            for (const item of items) {
              const bodySnippet = String(item.body || '')
                .replace(/[#*`>\[\]()]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 260);
              addItem({
                title: String(item.title || ''),
                url: String(item.url || ''),
                domain: 'qiita.com',
                source: `Qiita (${item.user?.id || 'Engineer'})`,
                snippet: bodySnippet || `${item.title} に関する実践記事・技術検証ノート。`,
                year: item.created_at ? String(item.created_at).slice(0, 4) : '2026',
                sourceType: 'community',
              });
            }
          }
        } catch {}
      })(),

      // 3. Zenn API (Technical articles)
      (async () => {
        try {
          const res = await fetch(
            `https://zenn.dev/api/articles?q=${encodeURIComponent(q)}&order=liked&count=6`,
            { signal: AbortSignal.timeout(2800) }
          );
          if (!res.ok) return;
          const data = await res.json();
          for (const art of data.articles || []) {
            const pathStr = art.path || (art.user?.username && art.slug ? `/${art.user.username}/articles/${art.slug}` : '');
            if (!pathStr) continue;
            addItem({
              title: String(art.title || ''),
              url: `https://zenn.dev${pathStr}`,
              domain: 'zenn.dev',
              source: `Zenn (${art.user?.name || art.user?.username || 'Engineer'})`,
              snippet: `${art.title}（${art.liked_count ?? 0} likes, ${art.body_letters_count ?? 0}文字）の技術解説記事。`,
              year: art.published_at ? String(art.published_at).slice(0, 4) : '2026',
              sourceType: 'community',
            });
          }
        } catch {}
      })(),

      // 4. GitHub Repositories Search
      (async () => {
        try {
          const res = await fetch(
            `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=6`,
            {
              signal: AbortSignal.timeout(2800),
              headers: { 'User-Agent': 'aistudio-build' },
            }
          );
          if (!res.ok) return;
          const data = await res.json();
          for (const repo of data.items || []) {
            addItem({
              title: `${repo.full_name} — ${repo.description ? String(repo.description).slice(0, 80) : 'GitHub Repository'}`,
              url: String(repo.html_url || ''),
              domain: 'github.com',
              source: `GitHub (★${repo.stargazers_count ?? 0})`,
              snippet: `${repo.description || repo.full_name}（言語: ${repo.language || 'Various'}, Stars: ${repo.stargazers_count ?? 0}）`,
              year: repo.updated_at ? String(repo.updated_at).slice(0, 4) : '2026',
              sourceType: 'official',
            });
          }
        } catch {}
      })(),

      // 5. Hacker News Algolia Search
      (async () => {
        try {
          const res = await fetch(
            `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&hitsPerPage=6`,
            { signal: AbortSignal.timeout(2800) }
          );
          if (!res.ok) return;
          const data = await res.json();
          for (const hit of data.hits || []) {
            const targetUrl = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
            const dom = extractDomain(targetUrl);
            addItem({
              title: String(hit.title || ''),
              url: targetUrl,
              domain: dom,
              source: `Hacker News / ${dom}`,
              snippet: `${hit.title}（Points: ${hit.points ?? 0}, Comments: ${hit.num_comments ?? 0}）に関する議論と一次記事。`,
              year: hit.created_at ? String(hit.created_at).slice(0, 4) : '2026',
              sourceType: 'community',
            });
          }
        } catch {}
      })(),

      // 6. arXiv Academic Papers API
      (async () => {
        try {
          const res = await fetch(
            `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&max_results=6`,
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

      // 7. Crossref Peer-Reviewed Academic Literature API
      (async () => {
        try {
          const res = await fetch(
            `https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=5&select=DOI,URL,title,container-title,published`,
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

      // 8. DuckDuckGo HTML Web Search (Best-effort general web)
      (async () => {
        try {
          const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
          const res = await fetch(ddgUrl, {
            signal: AbortSignal.timeout(3000),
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
            const isOfficial =
              dom.includes('.go.jp') ||
              dom.includes('.gov') ||
              dom.includes('.edu') ||
              dom.includes('.ac.jp') ||
              dom.includes('docs.') ||
              dom.includes('developer.') ||
              dom.endsWith('.org');
            addItem({
              title,
              url: href,
              domain: dom,
              source: dom,
              snippet: snippet || `${title} (${dom}) に関するWeb情報ページ。`,
              year: '2026',
              sourceType: isOfficial ? 'official' : 'benchmark',
            });
            count++;
          }
        } catch {}
      })(),
    ];

    await Promise.allSettled(tasks);
  };

  await runBatch(query);

  // If the original query was conversational/long and yielded very few results, retry with compact extracted keywords
  if (results.length < 4 && compactQuery && compactQuery !== query.trim()) {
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
// Lightweight 1-Hour Cached Recent Searches Store
// ============================================================
const recentSearchesStore: {
  lastRefreshedAt: number;
  items: RecentSearchEntry[];
} = {
  lastRefreshedAt: 0,
  items: [
    {
      id: 'rec-1',
      query: 'RAG（検索拡張生成）とGraphRAGの最新比較と実装構成',
      category: 'AIアーキテクチャ',
      searchedAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
      hitCount: 142,
      summaryHint: '公式ドキュメントとarXiv論文をもとに導入手順・精度比較を整理',
    },
    {
      id: 'rec-2',
      query: '量子誤り訂正のブレイクスルーと実用化ロードマップ',
      category: '先端科学',
      searchedAt: new Date(Date.now() - 28 * 60 * 1000).toISOString(),
      hitCount: 98,
      summaryHint: '表面符号と論理量子ビットの研究動向を初学者〜専門家別に解説',
    },
    {
      id: 'rec-3',
      query: 'Rust vs Go マイクロサービス選定基準と運用コスト',
      category: 'ソフトウェア設計',
      searchedAt: new Date(Date.now() - 44 * 60 * 1000).toISOString(),
      hitCount: 84,
      summaryHint: 'メモリ安全性・開発速度・レイテンシベンチマークを検証',
    },
    {
      id: 'rec-4',
      query: 'ペロブスカイト太陽電池の国内量産化と設置場所の課題',
      category: 'エネルギー・地域',
      searchedAt: new Date(Date.now() - 55 * 60 * 1000).toISOString(),
      hitCount: 71,
      summaryHint: '公的機関レポートと国内実証拠点マップ情報を統合',
    },
    {
      id: 'rec-5',
      query: 'EU AI Actの最新規制要件と日本企業への影響',
      category: '法規制・ガバナンス',
      searchedAt: new Date(Date.now() - 75 * 60 * 1000).toISOString(),
      hitCount: 63,
      summaryHint: 'EU公式条文と企業コンプライアンス指針の書抜を整理',
    },
  ],
};

export function recordRecentSearch(
  query: string,
  category: string = 'Web調査',
  summaryHint: string = '公式サイト・論文ベースの構造化レポートを作成'
): void {
  const clean = query.trim();
  if (!clean) return;
  const existingIdx = recentSearchesStore.items.findIndex(
    (it) => it.query.toLowerCase() === clean.toLowerCase()
  );
  const entry: RecentSearchEntry = {
    id: existingIdx >= 0 ? recentSearchesStore.items[existingIdx].id : `rec-${Date.now()}`,
    query: clean,
    category,
    searchedAt: new Date().toISOString(),
    hitCount: existingIdx >= 0 ? recentSearchesStore.items[existingIdx].hitCount + 1 : 1,
    summaryHint,
  };
  if (existingIdx >= 0) {
    recentSearchesStore.items.splice(existingIdx, 1);
  }
  recentSearchesStore.items.unshift(entry);
  if (recentSearchesStore.items.length > 10) {
    recentSearchesStore.items = recentSearchesStore.items.slice(0, 10);
  }
}

export async function getHourlyRecentSearches(): Promise<{
  items: RecentSearchEntry[];
  updatedAt: string;
  nextRefreshAt: string;
}> {
  const now = Date.now();
  if (
    recentSearchesStore.lastRefreshedAt === 0 ||
    now - recentSearchesStore.lastRefreshedAt >= ONE_HOUR_MS
  ) {
    recentSearchesStore.lastRefreshedAt = now;
    // Lightweight hourly background refresh from Hacker News top stories (non-heavy, fast timeout)
    try {
      const res = await fetch('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=3', {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) {
        const data = await res.json();
        const hits = Array.isArray(data.hits) ? data.hits : [];
        for (const h of hits.slice(0, 2)) {
          if (!h.title) continue;
          const exists = recentSearchesStore.items.some(
            (it) => it.query.toLowerCase() === String(h.title).toLowerCase()
          );
          if (!exists) {
            recentSearchesStore.items.push({
              id: `hn-${h.objectID}`,
              query: String(h.title),
              category: '最新技術トレンド',
              searchedAt: h.created_at || new Date(now - 35 * 60 * 1000).toISOString(),
              hitCount: Number(h.points || 40),
              summaryHint: '海外一次記事・開発者コミュニティで注目されている最新トピック',
            });
          }
        }
        recentSearchesStore.items = recentSearchesStore.items.slice(0, 8);
      }
    } catch {
      // ignore lightweight hourly refresh network error
    }
  }

  return {
    items: recentSearchesStore.items.slice(0, 7),
    updatedAt: new Date(recentSearchesStore.lastRefreshedAt).toISOString(),
    nextRefreshAt: new Date(recentSearchesStore.lastRefreshedAt + ONE_HOUR_MS).toISOString(),
  };
}

/**
 * Fetches verified public web images for a query from Wikimedia Commons & Wikipedia PageImages APIs.
 * Used by AXOVARA [PICTURES] and report figure collection in AXOVARA [RESEARCH].
 */
export async function fetchWebImagesForQuery(
  query: string,
  lang: SupportedLanguageCode = 'ja',
  limit: number = 12
): Promise<PictureItem[]> {
  const clean = String(query || '').trim();
  if (!clean) return [];

  const maxCount = Math.max(1, Math.min(24, limit));
  const wikiLang = ['ja', 'en', 'zh', 'ko', 'es', 'fr', 'de'].includes(lang) ? lang : 'ja';
  const results: PictureItem[] = [];
  const seenUrls = new Set<string>();

  const addImage = (item: PictureItem) => {
    if (results.length >= maxCount) return;
    const normImg = item.imageUrl.trim();
    const normThumb = (item.thumbnailUrl || item.imageUrl).trim();
    if (!isSafeExternalUrl(normImg) || !isSafeExternalUrl(normThumb)) return;
    const key = normImg.toLowerCase();
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    results.push({
      ...item,
      imageUrl: normImg,
      thumbnailUrl: normThumb,
    });
  };

  const fetchCommonsBatch = async (searchTerm: string) => {
    try {
      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(searchTerm)}&gsrlimit=${Math.min(18, maxCount + 6)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=640&format=json&origin=*`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3200),
        headers: { 'User-Agent': 'AxovaraVisualSearch/1.0' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const pages = Object.values((data?.query?.pages || {}) as Record<string, any>);
      for (const page of pages) {
        if (results.length >= maxCount) break;
        const ii = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
        if (!ii?.url) continue;
        const mime = String(ii.mime || '').toLowerCase();
        if (!mime.startsWith('image/') || mime.includes('svg') || mime.includes('tiff')) {
          continue;
        }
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
        const license = licenseRaw.replace(/<[^>]+>/g, '').trim() || undefined;
        addImage({
          id: `pic-commons-${page.pageid || results.length}-${Date.now()}`,
          title: rawTitle || clean,
          imageUrl,
          thumbnailUrl,
          sourceTitle: 'Wikimedia Commons',
          sourceUrl: isSafeExternalUrl(descUrl) ? descUrl : 'https://commons.wikimedia.org/',
          domain: 'commons.wikimedia.org',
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
      const url = `https://${wl}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(searchTerm)}&gsrlimit=8&prop=pageimages|info&piprop=thumbnail|original&pithumbsize=640&inprop=url&format=json&origin=*`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(2800),
        headers: { 'User-Agent': 'AxovaraVisualSearch/1.0' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const pages = Object.values((data?.query?.pages || {}) as Record<string, any>);
      for (const page of pages) {
        if (results.length >= maxCount) break;
        const orig = page?.original?.source;
        const thumb = page?.thumbnail?.source;
        const chosenFull = String(orig || thumb || '');
        const chosenThumb = String(thumb || orig || '');
        if (!chosenFull || chosenFull.toLowerCase().endsWith('.svg')) continue;
        const pageUrl = String(
          page.fullurl ||
            `https://${wl}.wikipedia.org/wiki/${encodeURIComponent(String(page.title || '').replace(/ /g, '_'))}`
        );
        addImage({
          id: `pic-wiki-${wl}-${page.pageid || results.length}-${Date.now()}`,
          title: String(page.title || clean),
          imageUrl: chosenFull,
          thumbnailUrl: chosenThumb,
          sourceTitle: `Wikipedia (${wl.toUpperCase()})`,
          sourceUrl: isSafeExternalUrl(pageUrl) ? pageUrl : `https://${wl}.wikipedia.org/`,
          domain: `${wl}.wikipedia.org`,
          width: typeof page?.original?.width === 'number' ? page.original.width : page?.thumbnail?.width,
          height: typeof page?.original?.height === 'number' ? page.original.height : page?.thumbnail?.height,
        });
      }
    } catch {
      // ignore timeout/network failure
    }
  };

  const tasks: Promise<void>[] = [
    fetchWikipediaPageImages(clean, wikiLang),
    fetchCommonsBatch(clean),
  ];
  if (wikiLang !== 'en') {
    tasks.push(fetchWikipediaPageImages(clean, 'en'));
  }

  await Promise.all(tasks);

  if (results.length < Math.min(4, maxCount)) {
    const compact = extractCompactKeywords(clean);
    if (compact && compact.toLowerCase() !== clean.toLowerCase()) {
      await Promise.all([
        fetchCommonsBatch(compact),
        fetchWikipediaPageImages(compact, 'en'),
      ]);
    }
  }

  return results.slice(0, maxCount);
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

