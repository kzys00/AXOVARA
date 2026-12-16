import path from 'node:path';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ThinkingLevel, Type } from '@google/genai';
import {
  ai,
  hasGeminiKey,
  parseJsonFromText,
  resolveRealUrl,
  fetchPageDetailsAndFigures,
  fetchPagePlainText,
  fetchDirectWebArticles,
  extractCompactKeywords,
  getTargetLanguageInstruction,
  generateContentWithFallback,
  classifyResearchWithDecisionApi,
  scoreSourcesWithDecisionApi,
  fetchGoogleMapsGrounding,
  getHourlyRecentSearches,
  recordRecentSearch,
  rollupAndResetServerPool,
  fetchWebImagesForQuery,
  fetchDictionaryAndEncyclopediaGrounding,
  fetchBingRssItems,
  selectRelevantVisualPagesWithGemini,
  filterAndRankImagesWithGemini,
  classifyPicturePoolAcrossTabsWithGemini,
} from './gemini.ts';
import { applyGeminiImageJudgments } from '../src/utils/imageRelevance.ts';
import {
  normalizeSearchQuery,
  parseRecentCookiePayload,
  serializeRecentCookiePayload,
  upsertPersonalSearchList,
} from '../src/utils/recentRanking.ts';
import { cosineSimilarity, similarityToPercent } from '../src/utils/similarity.ts';
import {
  extractDomain,
  isGoogleSearchOrRedirectUrl,
  isSafeExternalUrl,
} from '../src/utils/linkUtils.ts';
import { verifyEvidencePoints } from '../src/utils/evidenceParser.ts';
import {
  inferExpertiseFromAnswers,
  inferResearchDepthFromAnswers,
  sortCitationsByAuthority,
  stripCitationsFromReportText,
} from '../src/utils/researchHelpers.ts';
import type {
  CardSourceSection,
  CitationItem,
  ClarificationAnswer,
  ExpertiseLevel,
  GlossaryTerm,
  MapPlaceLink,
  PictureItem,
  PictureTabGroup,
  ReportFigure,
  ReportSection,
  ResearchReport,
  SiteSearchItem,
  SupportedLanguageCode,
  WordEntry,
} from '../src/types/search.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

let googleSearchQuotaBlockedUntil = 0;
function isGoogleSearchQuotaAvailable(): boolean {
  return Date.now() >= googleSearchQuotaBlockedUntil;
}
function markGoogleSearchQuotaError(err: any) {
  const msg = String(err?.message || err || '');
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
    googleSearchQuotaBlockedUntil = Date.now() + 5 * 60 * 1000;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function startSseKeepalive(res: Response, isClosed: () => boolean): () => void {
  const id = setInterval(() => {
    if (!isClosed() && !res.writableEnded) {
      try {
        res.write(': keepalive\n\n');
      } catch {}
    }
  }, 6000);
  return () => clearInterval(id);
}

function computeRelevanceScore(
  item: { title: string; snippet?: string; keyPoints?: string[]; tags?: string[] },
  query: string
) {
  if (!query || !query.trim()) {
    return { score: 0, hasTitleMatch: false, titleCount: 0, totalCount: 0 };
  }
  const qClean = query.trim().toLowerCase();
  const tokens = qClean.split(/[\s,、　+]+/g).filter(Boolean);
  const titleText = (item.title || '').toLowerCase();
  const snippetText = (item.snippet || '').toLowerCase();
  const bodyText = `${snippetText} ${(item.keyPoints || []).join(' ')} ${(item.tags || []).join(' ')}`;

  let titleCount = 0;
  let bodyCount = 0;

  if (tokens.length > 1 && titleText.includes(qClean)) {
    titleCount += 3;
  }

  for (const token of tokens) {
    if (!token) continue;
    let tIdx = 0;
    while ((tIdx = titleText.indexOf(token, tIdx)) !== -1) {
      titleCount += 1;
      tIdx += token.length;
    }
    let bIdx = 0;
    while ((bIdx = bodyText.indexOf(token, bIdx)) !== -1) {
      bodyCount += 1;
      bIdx += token.length;
    }
  }

  const hasTitleMatch = titleCount > 0;
  const totalCount = titleCount + bodyCount;
  const repeatBonus = totalCount >= 2 ? totalCount * 150 : 0;
  const score = (hasTitleMatch ? 10000 : 0) + titleCount * 1000 + bodyCount * 100 + repeatBonus;
  return { score, hasTitleMatch, titleCount, totalCount };
}

function getMimeTypeFromFile(filename: string, providedMime?: string): string {
  const ext = path.extname(filename).toLowerCase();
  const extMap: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.csv': 'text/csv',
  };
  return extMap[ext] || providedMime || 'application/octet-stream';
}

function normalizeClarifyQuestions(rawQuestions: any[]) {
  return rawQuestions
    .slice(0, 7)
    .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length > 0)
    .map((q, qIdx) => ({
      id: String(q.id || `q${qIdx + 1}`),
      question: String(q.question).trim(),
      category: ['expertise', 'direction', 'depth', 'scope'].includes(q.category) ? q.category : 'direction',
      multiSelect: Boolean(q.multiSelect),
      options: q.options
        .filter((o: any) => o && typeof o.label === 'string' && o.label.trim())
        .slice(0, 4)
        .map((o: any, oIdx: number) => ({
          id: String(o.id || `opt_${qIdx + 1}_${oIdx + 1}`),
          label: String(o.label).trim(),
          description: o.description ? String(o.description).trim() : undefined,
        })),
    }))
    .filter((q) => q.question.length > 0 && q.options.length > 0);
}

const PERSONAL_RECENT_COOKIE = 'axovara_recent';

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return fwdProto.split(',')[0]?.trim() === 'https';
}

function setPersonalRecentCookie(
  req: Request,
  res: Response,
  encodedVal: string,
  maxAgeSeconds = 30 * 24 * 60 * 60
) {
  const https = isHttpsRequest(req);
  const flags = https
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.append(
    'Set-Cookie',
    `${PERSONAL_RECENT_COOKIE}=${encodedVal}; Path=/; Max-Age=${maxAgeSeconds}; ${flags}`
  );
}

function verifyCookieMutationOrigin(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'AxovaraApp') return true;
  const origin = String(req.headers.origin || '').trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      hasServerKey: hasGeminiKey(),
      timestamp: new Date().toISOString(),
    });
  });

  // 1. Real-time Web Grounding Search (Gemini 4 Hydrogen + Resolved Direct URLs)
  app.post('/api/search', async (req: Request, res: Response) => {
    const { query, targetLanguage = 'ja' } = req.body as {
      query?: string;
      targetLanguage?: SupportedLanguageCode;
    };

    if (!query || typeof query !== 'string' || !query.trim()) {
      return res.status(400).json({ error: 'Search query is required' });
    }
    const cleanQuery = query.trim();
    const langLabel = getTargetLanguageInstruction(targetLanguage);

    const directArticlesPromise = fetchDirectWebArticles(cleanQuery, targetLanguage);

    let groundingSources: { title: string; url: string; domain: string; snippet?: string }[] = [];
    let executedQueries: string[] = [cleanQuery];
    let geminiCards: any[] = [];
    let overview = '';
    let geminiErrorMsg: string | null = null;

    if (hasGeminiKey() && isGoogleSearchQuotaAvailable()) {
      try {
        const prompt = `あなたは多次元ナレッジ検索エンジン「Axovara」のコアAIです。
必ず googleSearch ツールを使ってインターネット全体を検索し、実在するWebサイトの情報と正確なURLを収集してください。

【検索クエリ】: 「${cleanQuery}」
【出力言語】: ${langLabel}（ただし originalTitle には元Webページの本来のタイトルをそのまま保持し、必要なら title に ${langLabel} 訳を入れてください）

【必須ルール】
1. 合計 14 〜 20 枚の多様な検索結果カードを作成すること（手順 step、メリット pro、リスク・課題 con、コスト比較 cost_capex/cost_opex、専門家知見、現場事例、異分野視点を含む）。
2. 各カードの url には検索で見つかった実在のWebページのダイレクトURLを指定すること。Google検索画面（google.com/search）のURLは絶対に使わないこと。
3. 検索キーワードがタイトルに含まれるページ、およびページ内で複数回言及されているページを優先すること。
4. 出力は有効なJSONオブジェクトのみにすること。

JSONスキーマ:
{
  "overview": "検索対象全体の明快なエグゼクティブサマリー（200〜300文字、${langLabel}）",
  "cards": [
    {
      "id": "card-1",
      "title": "ページタイトル（${langLabel}）",
      "originalTitle": "元ページのタイトル",
      "source": "媒体・組織名",
      "sourceType": "official | paper | community | benchmark | serendipity",
      "url": "https://...",
      "lens": ["all", "expert"],
      "credibilityScore": 90,
      "year": "2026",
      "snippet": "本文内容に基づく具体的な解説（120〜180文字、${langLabel}）",
      "keyPoints": ["要点1", "要点2", "要点3"],
      "metrics": [{"label": "指標名", "value": "数値", "positive": true}],
      "tags": ["タグ1", "タグ2"],
      "comparisonCategory": "step | pro | con | cost_capex | cost_opex | neutral",
      "stepNumber": 1,
      "costEstimate": "費用目安（該当する場合）",
      "serendipityScore": 88,
      "serendipityInsight": "異分野の示唆（該当する場合）"
    }
  ]
}`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        });

        const candidate = response.candidates?.[0];
        const grounding = candidate?.groundingMetadata;
        const chunks = (grounding?.groundingChunks || []) as any[];
        if (grounding?.webSearchQueries?.length) {
          executedQueries = grounding.webSearchQueries;
        }

        const rawChunks = chunks.filter((c) => c.web?.uri).slice(0, 20);
        const resolvedChunks = await Promise.all(
          rawChunks.map(async (c) => {
            const rawUri = String(c.web.uri);
            const realUrl = (await resolveRealUrl(rawUri)) || rawUri;
            if (!isSafeExternalUrl(realUrl) || isGoogleSearchOrRedirectUrl(realUrl)) {
              return null;
            }
            return {
              title: String(c.web.title || extractDomain(realUrl)),
              url: realUrl,
              domain: extractDomain(realUrl),
            };
          })
        );
        groundingSources = resolvedChunks.filter((x): x is NonNullable<typeof x> => Boolean(x));

        const parsed = parseJsonFromText<{ overview?: string; cards?: any[] }>(response.text || '');
        if (parsed) {
          overview = parsed.overview || '';
          if (Array.isArray(parsed.cards)) {
            geminiCards = parsed.cards;
          }
        }
      } catch (err: any) {
        markGoogleSearchQuotaError(err);
        geminiErrorMsg = err?.message || 'Gemini search grounding error';
        console.warn('[Search] GoogleSearch grounding unavailable, synthesizing over live web sources:', geminiErrorMsg);
      }
    }

    const directArticles = await directArticlesPromise;

    if (hasGeminiKey() && geminiCards.length === 0 && directArticles.length > 0) {
      try {
        const sourceCatalog = directArticles.slice(0, 16).map((d, idx) => ({
          idx,
          title: d.title,
          url: d.url,
          source: d.source,
          snippet: d.snippet.slice(0, 160),
          year: d.year,
          sourceType: d.sourceType,
        }));
        const synthRes = await generateContentWithFallback({
          primaryModel: 'gemini-4-hydrogen',
          contents: `あなたは多次元検索エンジン「Axovara」の分析AIです。
クエリ「${cleanQuery}」に対して収集された実在Webページ一覧をもとに、${langLabel} でJSONを生成してください。

【収集済み実在Webページ】:
${JSON.stringify(sourceCatalog)}

【要件】
1. overview: 「${cleanQuery}」に関する明快でわかりやすいエグゼクティブサマリー（180〜260文字、${langLabel}）
2. cards: 上記の実在Webページのうち主要な14〜16枚を構造化し、各カードに comparisonCategory ("step" | "pro" | "con" | "cost_capex" | "cost_opex" | "neutral")、stepNumber (stepの場合は1〜5)、lens (["all", "expert" | "realvoice" | "critical" | "beginner"])、snippet (100〜140文字)、keyPoints (2〜3個)、originalTitle (元タイトルそのまま)、url (元URLそのまま) を付与してください。`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
          },
        });
        const parsedSynth = parseJsonFromText<{ overview?: string; cards?: any[] }>(synthRes.text || '');
        if (parsedSynth) {
          overview = parsedSynth.overview || overview;
          if (Array.isArray(parsedSynth.cards)) {
            geminiCards = parsedSynth.cards;
          }
        }
      } catch (synthErr: any) {
        console.warn('[Search] Secondary Gemini synthesis error:', synthErr?.message);
      }
    }

    const combinedWebSourcesMap = new Map<string, { title: string; url: string; domain: string; snippet?: string }>();
    for (const s of groundingSources) {
      if (!combinedWebSourcesMap.has(s.url)) combinedWebSourcesMap.set(s.url, s);
    }
    for (const d of directArticles) {
      if (!combinedWebSourcesMap.has(d.url)) {
        combinedWebSourcesMap.set(d.url, {
          title: d.title,
          url: d.url,
          domain: d.domain,
          snippet: d.snippet,
        });
      }
    }
    const allWebSources = Array.from(combinedWebSourcesMap.values());

    if (!hasGeminiKey() || (geminiCards.length === 0 && allWebSources.length === 0)) {
      return res.status(502).json({
        error: geminiErrorMsg || 'Gemini APIキーが未設定、または検索結果を取得できませんでした。',
      });
    }

    const usedUrls = new Set<string>();
    const finalCards: any[] = [];

    for (let i = 0; i < geminiCards.length; i++) {
      const c = geminiCards[i];
      let cardUrl = typeof c.url === 'string' ? c.url.trim() : '';

      if (cardUrl && isGoogleSearchOrRedirectUrl(cardUrl)) {
        const resolved = await resolveRealUrl(cardUrl);
        cardUrl = resolved || '';
      }

      if (!cardUrl || !isSafeExternalUrl(cardUrl) || isGoogleSearchOrRedirectUrl(cardUrl)) {
        const fallbackSource =
          allWebSources.find((s) => !usedUrls.has(s.url)) ||
          allWebSources[i % Math.max(1, allWebSources.length)];
        cardUrl = fallbackSource?.url || '';
      }

      if (!cardUrl) continue;
      usedUrls.add(cardUrl);
      const domain = extractDomain(cardUrl);
      const matchingSource = allWebSources.find((s) => s.url === cardUrl);

      const title = String(c.title || matchingSource?.title || domain);
      const originalTitle = String(c.originalTitle || matchingSource?.title || title);

      const cardObj = {
        id: String(c.id || `axovara-${Date.now()}-${i}`),
        title,
        originalTitle,
        source: String(c.source || domain),
        sourceType: ['paper', 'community', 'official', 'benchmark', 'serendipity'].includes(c.sourceType)
          ? c.sourceType
          : 'official',
        url: cardUrl,
        lens: Array.isArray(c.lens) && c.lens.length > 0 ? c.lens : ['all'],
        credibilityScore: typeof c.credibilityScore === 'number' ? Math.min(99, Math.max(60, Math.round(c.credibilityScore))) : 88,
        year: String(c.year || '2026'),
        snippet: String(c.snippet || matchingSource?.snippet || ''),
        keyPoints: Array.isArray(c.keyPoints) ? c.keyPoints.map(String) : [],
        metrics: Array.isArray(c.metrics) ? c.metrics : [],
        tags: Array.isArray(c.tags) ? c.tags.map(String) : [cleanQuery],
        comparisonCategory: c.comparisonCategory || 'neutral',
        stepNumber: typeof c.stepNumber === 'number' ? c.stepNumber : undefined,
        costEstimate: c.costEstimate ? String(c.costEstimate) : undefined,
        serendipityScore: typeof c.serendipityScore === 'number' ? c.serendipityScore : undefined,
        serendipityInsight: c.serendipityInsight ? String(c.serendipityInsight) : undefined,
      };

      const rel = computeRelevanceScore(cardObj, cleanQuery);
      finalCards.push({
        ...cardObj,
        relevanceScore: rel.score,
        titleMatched: rel.hasTitleMatch,
        queryOccurrences: rel.totalCount,
      });
    }

    for (let i = 0; i < directArticles.length && finalCards.length < 32; i++) {
      const art = directArticles[i];
      if (usedUrls.has(art.url)) continue;
      usedUrls.add(art.url);

      const cardObj = {
        id: `web-direct-${Date.now()}-${i}`,
        title: art.title,
        originalTitle: art.title,
        source: art.source,
        sourceType: art.sourceType,
        url: art.url,
        lens: art.sourceType === 'paper' ? ['all', 'expert'] : art.sourceType === 'community' ? ['all', 'realvoice'] : ['all', 'beginner'],
        credibilityScore: art.sourceType === 'paper' ? 94 : 86,
        year: art.year,
        snippet: art.snippet,
        keyPoints: [
          `${art.source} による「${cleanQuery}」関連の一次情報・記事`,
          `直接アクセス可能なURL: ${art.domain}`,
        ],
        tags: [cleanQuery, art.domain],
        comparisonCategory: 'neutral' as const,
      };
      const rel = computeRelevanceScore(cardObj, cleanQuery);
      finalCards.push({
        ...cardObj,
        relevanceScore: rel.score,
        titleMatched: rel.hasTitleMatch,
        queryOccurrences: rel.totalCount,
      });
    }

    finalCards.sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));

    return res.json({
      query: cleanQuery,
      overview: overview || `「${cleanQuery}」に関するインターネット検索と多次元分析の結果（${finalCards.length}件の検証済みリンク）。`,
      cards: finalCards,
      webSources: allWebSources.slice(0, 35),
      searchQueries: executedQueries,
      provider: groundingSources.length > 0 || geminiCards.length > 0 ? 'gemini-google-grounding' : 'live-web-search',
    });
  });

  // 2. Automatic Translation when user switches language
  app.post('/api/translate', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    const { targetLanguage = 'en', overview = '', cards = [] } = req.body as {
      targetLanguage: SupportedLanguageCode;
      overview?: string;
      cards?: any[];
    };

    const langLabel = getTargetLanguageInstruction(targetLanguage);
    const compactCards = (cards || []).slice(0, 32).map((c) => ({
      id: c.id,
      title: c.title,
      snippet: c.snippet,
      keyPoints: c.keyPoints || [],
      tags: c.tags || [],
      serendipityInsight: c.serendipityInsight || '',
    }));

    try {
      const response = await generateContentWithFallback({
        primaryModel: 'gemini-3.5-flash-lite',
        contents: `Translate the following JSON payload naturally and accurately into ${langLabel}.
Preserve all "id" values exactly as-is. Do not add commentary outside the JSON.

Payload:
${JSON.stringify({ overview, cards: compactCards })}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overview: { type: Type.STRING },
              cards: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    title: { type: Type.STRING },
                    snippet: { type: Type.STRING },
                    keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                    tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    serendipityInsight: { type: Type.STRING },
                  },
                  required: ['id', 'title', 'snippet', 'keyPoints', 'tags'],
                },
              },
            },
            required: ['overview', 'cards'],
          },
        },
      });

      const parsed = parseJsonFromText<{ overview?: string; cards?: any[] }>(response.text || '');
      if (!parsed) {
        return res.status(500).json({ error: 'Failed to parse translation output' });
      }
      return res.json(parsed);
    } catch (err: any) {
      console.error('[Translate] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Translation failed' });
    }
  });

  // 3. Evidence-Grounded Knowledge Card Summarization
  app.post('/api/summarize-card', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }

    const { card, targetLanguage = 'ja', fetchPageBody = true } = req.body as {
      card?: any;
      targetLanguage?: SupportedLanguageCode;
      fetchPageBody?: boolean;
    };

    if (!card || typeof card !== 'object' || !card.title) {
      return res.status(400).json({ error: 'Valid knowledge card is required' });
    }

    const langLabel = getTargetLanguageInstruction(targetLanguage);

    const sourceSections: CardSourceSection[] = [
      { id: 'title', label: 'タイトル', text: String(card.originalTitle || card.title) },
      { id: 'source', label: '出典・媒体', text: `${card.source || ''} (${card.year || '2026'})` },
    ];

    if (card.snippet) {
      sourceSections.push({ id: 'snippet', label: '概要文', text: String(card.snippet) });
    }
    if (Array.isArray(card.keyPoints)) {
      card.keyPoints.forEach((kp: string, idx: number) => {
        if (kp && String(kp).trim()) {
          sourceSections.push({ id: `kp-${idx + 1}`, label: `要点 #${idx + 1}`, text: String(kp) });
        }
      });
    }
    if (card.serendipityInsight) {
      sourceSections.push({ id: 'serendipity', label: '異分野インサイト', text: String(card.serendipityInsight) });
    }
    if (Array.isArray(card.metrics) && card.metrics.length > 0) {
      const mText = card.metrics.map((m: any) => `${m.label}: ${m.value}`).join(' / ');
      sourceSections.push({ id: 'metrics', label: '数値指標', text: mText });
    }

    let pageContentFetched = false;
    if (fetchPageBody && card.url && isSafeExternalUrl(card.url) && !isGoogleSearchOrRedirectUrl(card.url)) {
      const pageText = await fetchPagePlainText(card.url);
      if (pageText && pageText.length > 80) {
        pageContentFetched = true;
        sourceSections.push({
          id: 'webpage-body',
          label: 'リンク先ページ本文抜粋',
          text: pageText,
        });
      }
    }

    const formattedCorpus = sourceSections
      .map((sec) => `=== [${sec.label}] ===\n${sec.text}`)
      .join('\n\n');

    try {
      const response = await generateContentWithFallback({
        primaryModel: 'gemini-4-hydrogen',
        contents: `あなたは厳格な根拠明記型のドキュメント要約AIです。
以下の「知見カードおよびリンク先本文（資料テキスト）」**のみ**を徹底的に読み込み、専門用語をかみ砕いて分かりやすく要約してください。

【絶対遵守ルール】
1. 資料テキストに書かれていない外部知識・推測・創作は一切含めないでください。資料に書かれていないことは「記載なし」として含めないでください。
2. 出力言語は ${langLabel} にしてください。
3. 各要約ポイント（evidencePoints）について、必ず以下を明記してください：
   - point: 分かりやすく噛み砕いた要約ポイント
   - sourceSection: 上記の資料テキストのうち、どのセクション（例: "概要文", "要点 #1", "リンク先ページ本文抜粋"）から引用したか
   - exactQuote: そのセクション本文から**一言一句そのまま（verbatim）抜き出した根拠フレーズ**

【資料テキスト】
${formattedCorpus}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              easySummary: {
                type: Type.STRING,
                description: '資料テキストのみに基づいた、初心者にもわかりやすい全体の平易な要約（150〜280文字）',
              },
              evidencePoints: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    point: { type: Type.STRING },
                    sourceSection: { type: Type.STRING },
                    exactQuote: { type: Type.STRING },
                  },
                  required: ['point', 'sourceSection', 'exactQuote'],
                },
              },
            },
            required: ['easySummary', 'evidencePoints'],
          },
        },
      });

      const parsed = parseJsonFromText<{ easySummary: string; evidencePoints: any[] }>(response.text || '');
      if (!parsed) {
        return res.status(500).json({ error: 'Failed to generate grounded card summary' });
      }

      const verifiedPoints = verifyEvidencePoints(parsed.evidencePoints || [], sourceSections);

      return res.json({
        cardId: card.id,
        cardTitle: card.originalTitle || card.title,
        easySummary: parsed.easySummary,
        evidencePoints: verifiedPoints,
        sourceSections,
        pageContentFetched,
      });
    } catch (err: any) {
      console.error('[SummarizeCard] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Grounded summarization failed' });
    }
  });

  // 4. Chain Discovery ("芋づる式データ探索") + gemini-embedding-2 Semantic Similarity
  app.post('/api/chain-discover', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }

    const {
      seedQuery,
      seedCard,
      parentId = null,
      depth = 1,
      existingCards = [],
      targetLanguage = 'ja',
    } = req.body as {
      seedQuery?: string;
      seedCard?: { title?: string; snippet?: string; url?: string };
      parentId?: string | null;
      depth?: number;
      existingCards?: any[];
      targetLanguage?: SupportedLanguageCode;
    };

    const seedText = seedCard?.title
      ? `${seedCard.title} — ${seedCard.snippet || ''}`
      : (seedQuery || '').trim();

    if (!seedText) {
      return res.status(400).json({ error: 'Seed query or card is required' });
    }

    const langLabel = getTargetLanguageInstruction(targetLanguage);
    const directArticlesPromise = fetchDirectWebArticles(
      seedCard?.title || seedQuery || seedText.slice(0, 60),
      targetLanguage
    );

    try {
      let rawNodes: any[] = [];
      let groundingChunks: any[] = [];

      const gsPromise = isGoogleSearchQuotaAvailable()
        ? withTimeout(
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `あなたは「芋づる式（連想・連鎖型）ナレッジ探索エンジン」です。
起点トピック: 「${seedText}」

googleSearch ツールで関連する実在Webページを調査し、起点トピックから芋づる式に広がる **6〜8個の連鎖ノード** をJSON形式で返してください。
4つの連鎖タイプをバランスよく含めてください:
- "deep_dive"（技術詳細・深掘り）
- "prerequisite"（前提知識・背景・歴史）
- "application"（応用事例・派生ツール）
- "counterpoint"（代替技術・課題・批判的視点）

言語: ${langLabel}
注意: url は実在するダイレクトURLを返し、google.com/search は使わないこと。

JSON形式:
{
  "nodes": [
    {
      "title": "関連ページのタイトル",
      "url": "https://...",
      "source": "媒体名",
      "relationType": "deep_dive | prerequisite | application | counterpoint",
      "relationReason": "起点トピックとどう芋づる式に繋がるか（1文）",
      "snippet": "要約（100字程度）",
      "keyPoints": ["要点1", "要点2"],
      "nextKeywords": ["次に掘れるキーワード1", "キーワード2"]
    }
  ]
}`,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                tools: [{ googleSearch: {} }],
              },
            }),
            8000,
            'ChainDiscover googleSearch'
          ).catch((groundingErr: any) => {
            markGoogleSearchQuotaError(groundingErr);
            return null;
          })
        : Promise.resolve(null);

      const [directArticles, gsResponse] = await Promise.all([directArticlesPromise, gsPromise]);
      if (gsResponse) {
        const parsed = parseJsonFromText<{ nodes?: any[] }>(gsResponse.text || '');
        rawNodes = Array.isArray(parsed?.nodes) ? parsed.nodes : [];
        groundingChunks = (gsResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
      }

      if (rawNodes.length === 0) {
        const fallbackRes = await generateContentWithFallback({
          primaryModel: 'gemini-3.5-flash-lite',
          contents: `あなたは「芋づる式（連想・連鎖型）ナレッジ探索エンジン」です。
起点トピック: 「${seedText}」
収集済みのWeb記事候補:
${JSON.stringify(directArticles.slice(0, 12))}

これらを参考に、起点トピックから芋づる式に広がる **6〜8個の連鎖ノード** を ${langLabel} のJSON形式で返してください。
url には上記の実在URL（または確実なWikipedia/公式ドキュメントURL）を使い、google.com/search は使わないこと。
relationType は "deep_dive" | "prerequisite" | "application" | "counterpoint" のいずれかをバランス良く割り当てること。`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                nodes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      url: { type: Type.STRING },
                      source: { type: Type.STRING },
                      relationType: { type: Type.STRING },
                      relationReason: { type: Type.STRING },
                      snippet: { type: Type.STRING },
                      keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                      nextKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['title', 'url', 'relationType', 'relationReason', 'snippet'],
                  },
                },
              },
              required: ['nodes'],
            },
          },
        });
        const parsed = parseJsonFromText<{ nodes?: any[] }>(fallbackRes.text || '');
        rawNodes = Array.isArray(parsed?.nodes) ? parsed.nodes : [];
      }

      const resolvedChunkUrls = await Promise.all(
        groundingChunks.filter((c) => c.web?.uri).slice(0, 10).map(async (c) => {
          const resolved = (await resolveRealUrl(c.web.uri)) || c.web.uri;
          return isSafeExternalUrl(resolved) && !isGoogleSearchOrRedirectUrl(resolved)
            ? { title: c.web.title || extractDomain(resolved), url: resolved }
            : null;
        })
      );
      const validChunkUrls = resolvedChunkUrls.filter((x): x is NonNullable<typeof x> => Boolean(x));
      const fallbackPool = [
        ...validChunkUrls,
        ...directArticles.map((d) => ({ title: d.title, url: d.url })),
      ];

      const normalizedNodes = await Promise.all(
        rawNodes.map(async (n, idx) => {
          let nodeUrl = typeof n.url === 'string' ? n.url.trim() : '';
          if (nodeUrl && isGoogleSearchOrRedirectUrl(nodeUrl)) {
            nodeUrl = (await resolveRealUrl(nodeUrl)) || '';
          }
          if (!nodeUrl || !isSafeExternalUrl(nodeUrl) || isGoogleSearchOrRedirectUrl(nodeUrl)) {
            nodeUrl = fallbackPool[idx % Math.max(1, fallbackPool.length)]?.url || 'https://ja.wikipedia.org';
          }
          const dom = extractDomain(nodeUrl);
          return {
            id: `chain-${Date.now()}-${depth}-${idx}`,
            parentId,
            depth,
            title: String(n.title || `関連トピック ${idx + 1}`),
            url: nodeUrl,
            domain: dom,
            source: String(n.source || dom),
            relationType: ['deep_dive', 'prerequisite', 'application', 'counterpoint'].includes(n.relationType)
              ? n.relationType
              : 'deep_dive',
            relationReason: String(n.relationReason || '関連概念として抽出'),
            snippet: String(n.snippet || ''),
            keyPoints: Array.isArray(n.keyPoints) ? n.keyPoints.map(String) : [],
            nextKeywords: Array.isArray(n.nextKeywords) ? n.nextKeywords.map(String) : [],
            similarityScore: 78,
          };
        })
      );

      let matchedExistingCards: { id: string; title: string; url: string; similarityScore: number }[] = [];
      try {
        const cardSlice = (existingCards || []).slice(0, 12);
        const textsToEmbed = [
          seedText.slice(0, 1000),
          ...normalizedNodes.map((n) => `${n.title}\n${n.relationReason}\n${n.snippet}`.slice(0, 1000)),
          ...cardSlice.map((c) => `${c.title}\n${c.snippet || ''}`.slice(0, 800)),
        ];

        const embedResult = await ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: textsToEmbed.map((t) => ({ parts: [{ text: t }] })),
        });

        const embeddings = embedResult.embeddings || [];
        const seedVec = embeddings[0]?.values || [];

        if (seedVec.length > 0) {
          normalizedNodes.forEach((node, idx) => {
            const vec = embeddings[1 + idx]?.values;
            if (vec) {
              node.similarityScore = similarityToPercent(cosineSimilarity(seedVec, vec));
            }
          });

          const cardOffset = 1 + normalizedNodes.length;
          matchedExistingCards = cardSlice
            .map((c, idx) => {
              const vec = embeddings[cardOffset + idx]?.values;
              const sim = vec ? similarityToPercent(cosineSimilarity(seedVec, vec)) : 0;
              return {
                id: String(c.id),
                title: String(c.originalTitle || c.title),
                url: String(c.url || ''),
                similarityScore: sim,
              };
            })
            .filter((c) => c.id !== parentId)
            .sort((a, b) => b.similarityScore - a.similarityScore)
            .slice(0, 5);
        }
      } catch (embedErr: any) {
        console.warn('[ChainDiscover] Embedding calculation skipped:', embedErr?.message);
      }

      normalizedNodes.sort((a, b) => b.similarityScore - a.similarityScore);

      return res.json({
        seedText,
        nodes: normalizedNodes,
        matchedExistingCards,
      });
    } catch (err: any) {
      console.error('[ChainDiscover] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Chain discovery failed' });
    }
  });

  // 5. Analyze Documents & Files (.pdf, .docx, .xlsx, .pptx, .txt, .md, .csv)
  app.post('/api/documents/analyze', upload.single('file'), async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'Document file is required' });
    }

    const question = String(req.body?.question || '').trim();
    const targetLanguage = (req.body?.targetLanguage || 'ja') as SupportedLanguageCode;
    const langLabel = getTargetLanguageInstruction(targetLanguage);
    const mimeType = getMimeTypeFromFile(file.originalname, file.mimetype);
    const base64Data = file.buffer.toString('base64');

    try {
      const prompt = `アップロードされたドキュメント「${file.originalname}」を精読し、${langLabel} で以下のJSON形式のみで分析結果を出力してください。
推測はせず、必ず資料内の実在する記述に基づいて出力してください。
${question ? `\nユーザーからの質問: 「${question}」\n資料の記述を根拠として answer フィールドに明確に回答してください。` : ''}

JSONスキーマ:
{
  "summary": "文書全体の分かりやすい要約（200〜350文字）",
  "keyPoints": [
    {
      "point": "重要ポイント",
      "location": "出典箇所（例: p.2 第3段落 / Sheet1 / スライド4 など）",
      "quote": "資料内の該当箇所からの短い引用"
    }
  ],
  "extractedTable": {
    "headers": ["項目", "値・内容"],
    "rows": [["...", "..."]]
  },
  "answer": "ユーザー質問に対する回答（質問がある場合）"
}`;

      const response = await generateContentWithFallback({
        primaryModel: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
        },
      });

      const parsed = parseJsonFromText(response.text || '');
      if (!parsed) {
        return res.status(500).json({ error: 'Failed to parse document analysis response' });
      }

      return res.json({
        fileName: file.originalname,
        mimeType,
        summary: parsed.summary || '',
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
        extractedTable: parsed.extractedTable,
        answer: parsed.answer || '',
      });
    } catch (err: any) {
      console.error('[DocAnalyze] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Document analysis failed' });
    }
  });

  // 6. Multi-turn Gemini Chatbot
  app.post('/api/chat', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }

    const {
      messages = [],
      rolePreset = 'strategist',
      modelMode = 'balanced',
      targetLanguage = 'ja',
      searchContext = '',
    } = req.body as {
      messages?: { role: 'user' | 'model'; text: string }[];
      rolePreset?: string;
      modelMode?: 'balanced' | 'deep' | 'fast';
      targetLanguage?: SupportedLanguageCode;
      searchContext?: string;
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Chat messages are required' });
    }

    const langLabel = getTargetLanguageInstruction(targetLanguage);
    const roleMap: Record<string, string> = {
      strategist: 'あなたは多次元リサーチ参謀です。複数の視点（技術・コスト・リスク・実装手順）を整理し、具体的かつ構造的に助言します。',
      critic: 'あなたは厳格な批判的レビューアです。見落とされがちな前提の穴・運用リスク・コスト増要因を冷静に指摘します。',
      tutor: 'あなたは親しみやすい入門チューターです。専門用語を具体例や比喩でかみ砕いて分かりやすく説明します。',
      architect: 'あなたはシニア実装アーキテクトです。設計パターン・スケーラビリティ・セキュリティ・保守性を軸に回答します。',
    };

    const systemInstruction = `${roleMap[rolePreset] || roleMap.strategist}
回答言語: ${langLabel}。
${searchContext ? `\n現在ユーザーが参照中の検索コンテキスト:\n${searchContext.slice(0, 4000)}` : ''}`;

    const model = modelMode === 'fast' ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';
    const config: any = {
      systemInstruction,
    };
    if (modelMode === 'deep') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
    }

    try {
      const contents = messages.map((m) => ({
        role: m.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(m.text || '') }],
      }));

      const response = await generateContentWithFallback({
        primaryModel: model,
        contents,
        config,
      });
      const activeModelLabel = modelMode === 'deep' ? 'gemini-4-hydrogen (Deep Thinking)' : model;

      return res.json({
        reply: response.text || '',
        modelUsed: activeModelLabel,
      });
    } catch (err: any) {
      console.error('[Chat] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Chat request failed' });
    }
  });

  // 7. Autonomous Multi-Step Deep Research via SSE
  app.post('/api/deep-research', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }

    const { query, targetLanguage = 'ja' } = req.body as {
      query?: string;
      targetLanguage?: SupportedLanguageCode;
    };
    if (!query || !query.trim()) {
      return res.status(400).json({ error: 'Research topic is required' });
    }
    const cleanQuery = query.trim();
    const langLabel = getTargetLanguageInstruction(targetLanguage);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        clientClosed = true;
      }
    });

    const stopKeepalive = startSseKeepalive(res, () => clientClosed);

    const sendEvent = (event: string, data: any) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      sendEvent('step', {
        id: 'plan',
        status: 'running',
        label: '研究計画の策定とサブクエリ分解',
      });

      const planRes = await generateContentWithFallback({
        primaryModel: 'gemini-3.5-flash-lite',
        contents: `テーマ「${cleanQuery}」を多角的に調査するための4つの独立した調査視点（例: 技術原理、最新動向・実例、課題・反論、コスト・比較）をJSON配列 subQueries (string[]) として返してください。言語: ${langLabel}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['subQueries'],
          },
        },
      });

      const planJson = parseJsonFromText<{ subQueries?: string[] }>(planRes.text || '');
      const subQueries = (planJson?.subQueries || [cleanQuery]).slice(0, 4);

      sendEvent('step', {
        id: 'plan',
        status: 'done',
        label: '研究計画の策定とサブクエリ分解',
        detail: subQueries.join(' / '),
      });

      sendEvent('step', {
        id: 'search',
        status: 'running',
        label: `Web広域検索（${subQueries.length}つの視点で並列調査中）`,
      });

      const findings: string[] = [];
      const sourceMap = new Map<string, { title: string; url: string; domain: string }>();

      await Promise.all(
        subQueries.map(async (sq, idx) => {
          try {
            let handledByGrounding = false;
            if (isGoogleSearchQuotaAvailable()) {
              try {
                const searchRes = await withTimeout(
                  ai.models.generateContent({
                    model: 'gemini-4-hydrogen',
                    contents: `「${cleanQuery}」の観点「${sq}」について googleSearch を使い、事実・数値・事例・反対意見を${langLabel}で簡潔かつ正確に要約してください。`,
                    config: {
                      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                      tools: [{ googleSearch: {} }],
                    },
                  }),
                  8000,
                  'DeepResearch googleSearch'
                );

                if (searchRes.text) {
                  findings.push(`### 視点${idx + 1}: ${sq}\n${searchRes.text}`);
                }

                const chunks = (searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
                const resolvedUrls = await Promise.all(
                  chunks.slice(0, 5).map(async (c) => {
                    if (!c.web?.uri) return null;
                    const realUrl = (await resolveRealUrl(c.web.uri)) || c.web.uri;
                    if (!isSafeExternalUrl(realUrl) || isGoogleSearchOrRedirectUrl(realUrl)) return null;
                    return {
                      title: String(c.web.title || extractDomain(realUrl)),
                      url: realUrl,
                      domain: extractDomain(realUrl),
                    };
                  })
                );
                for (const sObj of resolvedUrls) {
                  if (sObj && !sourceMap.has(sObj.url)) {
                    sourceMap.set(sObj.url, sObj);
                    sendEvent('source', sObj);
                  }
                }
                handledByGrounding = true;
              } catch (err: any) {
                markGoogleSearchQuotaError(err);
              }
            }

            if (!handledByGrounding) {
              const webItems = await fetchDirectWebArticles(sq, targetLanguage);
              for (const w of webItems.slice(0, 5)) {
                if (!sourceMap.has(w.url)) {
                  const sObj = { title: w.title, url: w.url, domain: w.domain };
                  sourceMap.set(w.url, sObj);
                  sendEvent('source', sObj);
                }
              }
              const subSummary = await generateContentWithFallback({
                primaryModel: 'gemini-3.5-flash-lite',
                contents: `「${cleanQuery}」の観点「${sq}」について、以下のWeb一次資料を踏まえて事実・数値・事例・課題を${langLabel}で簡潔に整理してください。\n${JSON.stringify(webItems.slice(0, 5))}`,
              });
              if (subSummary.text) {
                findings.push(`### 視点${idx + 1}: ${sq}\n${subSummary.text}`);
              }
            }
          } catch (e) {
            console.warn('[DeepResearch] sub-query error:', e);
          }
        })
      );

      const sourcesList = Array.from(sourceMap.values());
      if (clientClosed) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (findings.length === 0 && sourcesList.length === 0) {
        sendEvent('error', {
          message: '指定されたテーマのWeb一次情報を取得できませんでした。キーワードを変えて再試行してください。',
        });
        if (!res.writableEnded) res.end();
        return;
      }

      sendEvent('step', {
        id: 'search',
        status: 'done',
        label: `Web広域検索完了（${sourcesList.length}件の一次ソースを収集）`,
      });

      sendEvent('step', {
        id: 'synthesize',
        status: 'running',
        label: '全収集ソースのクロス検証と統合レポート生成中',
      });

      const numberedSources = sourcesList
        .map((s, i) => `[${i + 1}] ${s.title} (${s.url})`)
        .join('\n');

      const effectiveFindings =
        findings.length > 0
          ? findings.join('\n\n').slice(0, 7500)
          : `収集済み参照ソース:\n${numberedSources}`;

      const reportRes = await generateContentWithFallback({
        primaryModel: 'gemini-4-hydrogen',
        primaryTimeoutMs: 22000,
        contents: `あなたは調査アナリストです。以下の複数視点からの調査メモと参照URLリストを統合し、${langLabel} で体系的なディープリサーチレポートを作成してください。
該当箇所には必ず出典番号 [1], [2] のように引用を付けてください。

【調査テーマ】: ${cleanQuery}

【収集された各視点の調査結果】:
${effectiveFindings}

【参照可能な実在ソース一覧】:
${numberedSources}

出力構成:
1. エグゼクティブ・サマリー
2. 現状と主要メカニズム
3. 定量比較・メリットと実績
4. 課題・リスク・反論の検証
5. 実践的アクション提言`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      sendEvent('step', {
        id: 'synthesize',
        status: 'done',
        label: '統合レポート生成完了',
      });

      sendEvent('report', {
        report: reportRes.text || '',
        sources: sourcesList,
      });
      sendEvent('done', { ok: true });
      if (!res.writableEnded) res.end();
    } catch (err: any) {
      console.error('[DeepResearch] Error:', err?.message);
      sendEvent('error', { message: err?.message || 'Deep research failed' });
      if (!res.writableEnded) res.end();
    } finally {
      stopKeepalive();
    }
  });

  // 8. Recent Searches (Hourly Pool Ranking + Cookie-Based Personal Ranking)
  app.get('/api/recent-searches', async (req: Request, res: Response) => {
    try {
      const data = await getHourlyRecentSearches();
      const cookies = parseCookieHeader(req.headers.cookie);
      const personalItems = parseRecentCookiePayload(cookies[PERSONAL_RECENT_COOKIE]);
      return res.json({
        ...data,
        personalItems,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load recent searches' });
    }
  });

  app.post('/api/recent-searches/personal', (req: Request, res: Response) => {
    if (!verifyCookieMutationOrigin(req)) {
      return res.status(403).json({ error: 'Invalid request origin' });
    }
    const {
      query: rawQuery,
      category = 'Web調査',
      summaryHint = '最近の検索履歴より',
      mode = 'research',
    } = req.body as {
      query?: string;
      category?: string;
      summaryHint?: string;
      mode?: 'research' | 'pictures' | 'words' | 'sites';
    };

    const cleanQuery = String(rawQuery || '').trim().slice(0, 200);
    if (!cleanQuery) {
      return res.status(400).json({ error: 'Search query is required' });
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const prevPersonal = parseRecentCookiePayload(cookies[PERSONAL_RECENT_COOKIE]);
    const nextPersonal = upsertPersonalSearchList(
      prevPersonal,
      {
        query: cleanQuery,
        category: String(category || 'Web調査').slice(0, 60),
        summaryHint: String(summaryHint || '').slice(0, 120),
        mode,
      },
      12
    );
    setPersonalRecentCookie(req, res, serializeRecentCookiePayload(nextPersonal));

    const poolStats = recordRecentSearch(
      cleanQuery,
      String(category || 'Web調査').slice(0, 60),
      String(summaryHint || '最近の検索履歴より').slice(0, 120),
      mode
    );

    return res.json({
      personalItems: nextPersonal,
      poolStats,
    });
  });

  app.delete('/api/recent-searches/personal', (req: Request, res: Response) => {
    if (!verifyCookieMutationOrigin(req)) {
      return res.status(403).json({ error: 'Invalid request origin' });
    }
    const targetQuery = String((req.body as { query?: string })?.query || '').trim();
    if (!targetQuery) {
      setPersonalRecentCookie(req, res, encodeURIComponent('[]'), 0);
      return res.json({ personalItems: [] });
    }
    const normTarget = normalizeSearchQuery(targetQuery);
    const cookies = parseCookieHeader(req.headers.cookie);
    const prevPersonal = parseRecentCookiePayload(cookies[PERSONAL_RECENT_COOKIE]);
    const nextPersonal = prevPersonal.filter((it) => normalizeSearchQuery(it.query) !== normTarget);
    setPersonalRecentCookie(req, res, serializeRecentCookiePayload(nextPersonal));
    return res.json({ personalItems: nextPersonal });
  });

  app.post('/api/recent-searches/rollup', async (req: Request, res: Response) => {
    if (!verifyCookieMutationOrigin(req)) {
      return res.status(403).json({ error: 'Invalid request origin' });
    }
    try {
      const data = await rollupAndResetServerPool();
      return res.json(data);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to roll up rankings' });
    }
  });

  // 9. Uploaded / Recorded Audio Transcription (gemini-3.5-transcribe)
  app.post('/api/transcribe-audio', upload.single('audio'), async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'Audio file is required' });
    }
    const targetLanguage = (req.body?.targetLanguage || 'ja') as SupportedLanguageCode;
    const langLabel = getTargetLanguageInstruction(targetLanguage);
    const ext = path.extname(file.originalname).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.mp3': 'audio/mp3',
      '.wav': 'audio/wav',
      '.webm': 'audio/webm',
      '.m4a': 'audio/mp4',
      '.ogg': 'audio/ogg',
    };
    const mimeType = mimeMap[ext] || file.mimetype || 'audio/mp3';

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: file.buffer.toString('base64'),
              },
            },
            {
              text: `Transcribe this audio accurately. If spoken in another language or mixed speech, preserve exact meaning cleanly (${langLabel}).`,
            },
          ],
        },
      });
      return res.json({
        fileName: file.originalname,
        transcript: (response.text || '').trim(),
      });
    } catch (err: any) {
      console.error('[TranscribeAudio] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Audio transcription failed' });
    }
  });

  // 10. Step 2: Generate up to 7 multiple-choice clarifying questions
  app.post('/api/clarify', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    const { query = '', fileSummary = '', targetLanguage = 'ja' } = req.body as {
      query?: string;
      fileSummary?: string;
      targetLanguage?: SupportedLanguageCode;
    };
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery && !String(fileSummary || '').trim()) {
      return res.status(400).json({ error: 'Query or uploaded file summary is required' });
    }
    const langLabel = getTargetLanguageInstruction(targetLanguage);

    try {
      const prompt = `あなたは、はじめて調べる人にも寄り添う親しみやすい調査ガイドAIです。
ユーザーが調べたいテーマとアップロード資料の内容を踏まえ、調べる方向を決めるための **かんたんで選びやすい選択式質問を 4〜7問（最大7問）** 作ってください。

【ユーザーの入力テーマ】: ${cleanQuery || '（添付資料を中心とした調査）'}
${fileSummary ? `【添付資料の要約】: ${String(fileSummary).slice(0, 1200)}` : ''}
【出力言語】: ${langLabel}

【言葉遣いの必須ルール（最重要）】
- すべての質問文・選択肢(label)・補足説明(description)は、**中学生〜一般の人でもパッと見て意味がわかる「やさしい日常の言葉」**で書いてください。
- 難しい専門用語・カタカナの横文字・堅苦しいビジネス用語は使わないでください（もし必要な言葉なら「〜（〇〇のこと）」のようにやさしく言い換えてください）。
- 例：「技術的詳細度・アーキテクチャ要件」→ ✕ ／ 「どのくらいわかりやすく説明しますか？」→ ◎

【質問の構成ルール】
1. 1問目は必ず「このテーマについてどのくらい知っているか（category: "expertise"）」を聞くやさしい質問にすること。
   選択肢には「はじめて調べる（専門用語なしでやさしく）」「だいたい知っている（大事なポイント中心）」「かなり詳しい（くわしい仕組みやデータまで）」のような親しみやすい表現を入れること。
2. 2問目以降は「とくに知りたいこと（direction）」「くらべたい範囲や地域（scope）」「どんな形で知りたいか（depth）」など、このテーマに合わせた具体的な選択肢を用意すること。
3. 質問数は4〜7問。各質問には3〜4個の短い選択肢（options）を設定すること。`;

      const response = await generateContentWithFallback({
        primaryModel: 'gemini-3.5-flash-lite',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    question: { type: Type.STRING },
                    category: { type: Type.STRING },
                    multiSelect: { type: Type.BOOLEAN },
                    options: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          label: { type: Type.STRING },
                          description: { type: Type.STRING },
                        },
                        required: ['id', 'label'],
                      },
                    },
                  },
                  required: ['id', 'question', 'category', 'options'],
                },
              },
            },
            required: ['questions'],
          },
        },
      });

      const parsed = parseJsonFromText<{ questions?: any[] }>(response.text || '');
      let questions = normalizeClarifyQuestions(Array.isArray(parsed?.questions) ? parsed.questions : []);

      // Retry once cleanly with prompt-guided JSON if schema output came back empty
      if (questions.length === 0) {
        const retryRes = await generateContentWithFallback({
          primaryModel: 'gemini-4-hydrogen',
          contents: `${prompt}\n\nJSONのみで返してください: {"questions": [{"id":"q1","question":"...","category":"expertise","multiSelect":false,"options":[{"id":"o1","label":"..."}]}]}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
          },
        });
        const retryParsed = parseJsonFromText<{ questions?: any[] }>(retryRes.text || '');
        questions = normalizeClarifyQuestions(Array.isArray(retryParsed?.questions) ? retryParsed.questions : []);
      }

      if (questions.length === 0) {
        return res.status(502).json({
          error: '確認質問の生成結果が空でした。再試行するか、スキップして調査を開始してください。',
        });
      }

      // Ensure there is always a friendly, plain-language search duration & depth question
      const hasDurationQuestion = questions.some((q) => {
        const textBlob = `${q.question} ${(q.options || []).map((o: any) => o.label || '').join(' ')}`;
        return /時間|サクッと|じっくり|短時間|minute|hour|how long|how deep|quick|thorough|时长|시간|tiempo|temps|dauer/i.test(
          textBlob
        );
      });
      if (!hasDurationQuestion) {
        const effortByLang: Record<
          SupportedLanguageCode,
          {
            question: string;
            options: { id: string; label: string; description: string }[];
          }
        > = {
          ja: {
            question:
              '調べるのに、どのくらい時間をかけますか？（時間によって調べる資料の数と詳しさが変わります）',
            options: [
              {
                id: 'effort_quick',
                label: 'サクッと短時間で確認（要点中心）',
                description: 'まずは大事なポイントだけを公式情報から素早くまとめます',
              },
              {
                id: 'effort_standard',
                label: 'ふつうの時間でバランスよく調査',
                description: '公式サイトや論文など複数の視点からわかりやすく整理します',
              },
              {
                id: 'effort_thorough',
                label: 'じっくり時間をかけて多角的に深掘り',
                description: 'より多くの公式サイト・論文・事例や課題まで幅広く集めて詳しくまとめます',
              },
            ],
          },
          en: {
            question:
              'How much time should we spend researching? (More time gathers more sources and deeper detail)',
            options: [
              {
                id: 'effort_quick',
                label: 'Quick check (key takeaways)',
                description: 'Summarize the core points rapidly from trusted official sources',
              },
              {
                id: 'effort_standard',
                label: 'Standard balanced research',
                description: 'Combine official docs and research papers cleanly',
              },
              {
                id: 'effort_thorough',
                label: 'Deep multi-angle investigation',
                description: 'Collect wide academic papers, official reports, and contrasting views',
              },
            ],
          },
          zh: {
            question: '希望花费多少时间进行检索？（时长会影响收集的资料数量与深度）',
            options: [
              {
                id: 'effort_quick',
                label: '快速浏览（核心要点）',
                description: '从权威官方信息中快速提炼重点',
              },
              {
                id: 'effort_standard',
                label: '标准均衡检索',
                description: '结合官方资料与论文进行清晰整理',
              },
              {
                id: 'effort_thorough',
                label: '深入多角度全面调研',
                description: '广泛收集更多论文、官方报告及不同观点',
              },
            ],
          },
          ko: {
            question: '검색에 얼마나 시간을 들일까요? (시간에 따라 수집 자료 수와 깊이가 달라집니다)',
            options: [
              {
                id: 'effort_quick',
                label: '빠르게 핵심만 확인',
                description: '공식 정보를 중심으로 핵심 요약만 신속히 정리합니다',
              },
              {
                id: 'effort_standard',
                label: '표준 균형 조사',
                description: '공식 자료와 논문을 균형 있게 정리합니다',
              },
              {
                id: 'effort_thorough',
                label: '시간을 들여 다각도 심층 조사',
                description: '더 많은 공식 문서·논문·사례와 다양한 관점을 폭넓게 수집합니다',
              },
            ],
          },
          es: {
            question:
              '¿Cuánto tiempo quieres dedicar a la búsqueda? (Más tiempo reúne más fuentes y detalle)',
            options: [
              {
                id: 'effort_quick',
                label: 'Revisión rápida (puntos clave)',
                description: 'Resume lo esencial rápidamente desde fuentes oficiales',
              },
              {
                id: 'effort_standard',
                label: 'Investigación equilibrada',
                description: 'Combina documentos oficiales y estudios clave',
              },
              {
                id: 'effort_thorough',
                label: 'Análisis profundo multi-perspectiva',
                description: 'Recopila amplios artículos académicos, informes y casos reales',
              },
            ],
          },
          fr: {
            question:
              'Combien de temps consacrer à la recherche ? (Plus de temps augmente le nombre et la richesse des sources)',
            options: [
              {
                id: 'effort_quick',
                label: 'Aperçu rapide (essentiel)',
                description: 'Synthèse rapide à partir des sources officielles principales',
              },
              {
                id: 'effort_standard',
                label: 'Recherche équilibrée',
                description: 'Croise documents officiels et études clés',
              },
              {
                id: 'effort_thorough',
                label: 'Exploration approfondie multi-angles',
                description: 'Collecte un large éventail d’articles scientifiques et rapports officiels',
              },
            ],
          },
          de: {
            question:
              'Wie viel Zeit soll für die Recherche investiert werden? (Mehr Zeit sammelt mehr Quellen und Tiefe)',
            options: [
              {
                id: 'effort_quick',
                label: 'Schnellcheck (Kernpunkte)',
                description: 'Fasst das Wichtigste rasch aus offiziellen Quellen zusammen',
              },
              {
                id: 'effort_standard',
                label: 'Ausgewogene Standard-Recherche',
                description: 'Kombiniert offizielle Dokumente und Fachstudien übersichtlich',
              },
              {
                id: 'effort_thorough',
                label: 'Gründliche Tiefenanalyse',
                description: 'Sammelt zahlreiche Fachartikel, offizielle Berichte und Gegenperspektiven',
              },
            ],
          },
        };
        const chosenEffort = effortByLang[targetLanguage] || effortByLang.ja;
        const effortQuestion = {
          id: 'q_effort',
          question: chosenEffort.question,
          category: 'depth',
          multiSelect: false,
          options: chosenEffort.options,
        };
        const first = questions.slice(0, 1);
        const rest = questions.slice(1, 6);
        questions = [...first, effortQuestion, ...rest].slice(0, 7);
      } else {
        questions = questions.slice(0, 7);
      }

      return res.json({ questions });
    } catch (err: any) {
      console.error('[Clarify] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Clarification generation failed' });
    }
  });

  // 11. Steps 3-5: Guided Chain Research Flow via SSE
  app.post('/api/research-flow', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }

    const {
      query = '',
      answers = [],
      fileContext = '',
      fileName = '',
      targetLanguage = 'ja',
      latLng = null,
    } = req.body as {
      query?: string;
      answers?: ClarificationAnswer[];
      fileContext?: string;
      fileName?: string;
      targetLanguage?: SupportedLanguageCode;
      latLng?: { latitude: number; longitude: number } | null;
    };

    const cleanQuery = String(query || '').trim() || (fileName ? `${fileName}の調査` : '');
    if (!cleanQuery) {
      return res.status(400).json({ error: 'Research query is required' });
    }

    const langLabel = getTargetLanguageInstruction(targetLanguage);
    const clarificationsText = (answers || [])
      .map((a) => `Q: ${a.question} -> A: ${(a.selectedLabels || []).join(', ')}`)
      .join('\n');

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        clientClosed = true;
      }
    });

    const stopKeepalive = startSseKeepalive(res, () => clientClosed);

    const sendEvent = (event: string, data: any) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      sendEvent('step', {
        id: 'decision',
        status: 'running',
        label: '質問回答と専門レベル・調査方針を解析中',
      });

      const researchDepth = inferResearchDepthFromAnswers(answers || []);
      const perspectiveCount = researchDepth === 'quick' ? 2 : researchDepth === 'thorough' ? 4 : 3;
      const scoreLimit = researchDepth === 'quick' ? 10 : researchDepth === 'thorough' ? 16 : 12;
      const sourceLimit = researchDepth === 'quick' ? 6 : researchDepth === 'thorough' ? 11 : 9;

      const angleFocus = (answers || [])
        .slice(1, 4)
        .flatMap((a) => a.selectedLabels)
        .join(' ');
      const expandedQuery = angleFocus ? `${cleanQuery} ${angleFocus}` : cleanQuery;

      // Launch decision classification, initial web retrieval, and multi-perspective query planning in parallel
      const hop1Promise = fetchDirectWebArticles(cleanQuery, targetLanguage);
      const hopQueriesPromise = generateContentWithFallback({
        primaryModel: 'gemini-3.5-flash-lite',
        contents: `テーマ「${cleanQuery}」（ユーザーの関心: ${angleFocus || '全体'}）について、公式サイト・公的機関・学術論文・事例と課題など「異なる視点」から幅広く資料を探すための検索キーワードを ${perspectiveCount} 個、JSON配列 queries (string[]) で返してください。`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              queries: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['queries'],
          },
        },
      }).catch(() => null);

      const decisionIntent = await classifyResearchWithDecisionApi({
        query: cleanQuery,
        clarificationsText,
      });
      const expertiseLevel: ExpertiseLevel = inferExpertiseFromAnswers(
        answers,
        decisionIntent.suggestedLevel
      );

      sendEvent('decision', {
        needsMaps: decisionIntent.needsMapsGrounding,
        topicDomain: decisionIntent.topicDomain,
        expertiseLevel,
      });

      const depthLabel =
        researchDepth === 'quick'
          ? '短時間・要点モード'
          : researchDepth === 'thorough'
          ? 'じっくり多角・深掘りモード'
          : '標準バランスモード';

      sendEvent('step', {
        id: 'decision',
        status: 'done',
        label: '質問回答と調査方針の決定完了',
        detail: `わかりやすいレベル: ${expertiseLevel === 'beginner' ? '入門・やさしく' : expertiseLevel === 'expert' ? 'くわしい専門解説' : '標準バランス'} / 調査規模: ${depthLabel} / 分野: ${decisionIntent.topicDomain}${decisionIntent.needsMapsGrounding ? '（地図情報連携あり）' : ''}`,
      });

      sendEvent('step', {
        id: 'chain_search',
        status: 'running',
        label: `公式サイト・論文など様々な視点の資料を収集しています（${depthLabel}）`,
      });

      const gsOfficialPromise = isGoogleSearchQuotaAvailable()
        ? withTimeout(
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Find authoritative official websites, government/institutional reports, and peer-reviewed academic papers about "${expandedQuery}". Prioritize diverse primary sources.`,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                tools: [{ googleSearch: {} }],
              },
            }),
            7000,
            'ResearchFlow googleSearch official'
          ).catch((err: any) => {
            markGoogleSearchQuotaError(err);
            return null;
          })
        : Promise.resolve(null);

      const gsBroadPromise =
        researchDepth === 'thorough' && isGoogleSearchQuotaAvailable()
          ? withTimeout(
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: `Find comparative studies, real-world case studies, statistics, and critical viewpoints or limitations about "${cleanQuery}".`,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  tools: [{ googleSearch: {} }],
                },
              }),
              7000,
              'ResearchFlow googleSearch broad'
            ).catch((err: any) => {
              markGoogleSearchQuotaError(err);
              return null;
            })
          : Promise.resolve(null);

      const mapsPromise = decisionIntent.needsMapsGrounding
        ? withTimeout(fetchGoogleMapsGrounding(expandedQuery, latLng), 6000, 'GoogleMaps Grounding').catch(() => ({
            summaryText: '',
            mapPlaces: [],
          }))
        : Promise.resolve({ summaryText: '', mapPlaces: [] });

      const [hop1Articles, hopQueriesRes] = await Promise.all([hop1Promise, hopQueriesPromise]);
      const parsedHopQueries = parseJsonFromText<{ queries?: string[] }>(hopQueriesRes?.text || '');
      const plannedQueries = (
        Array.isArray(parsedHopQueries?.queries) && parsedHopQueries.queries.length > 0
          ? parsedHopQueries.queries
          : [
              `${extractCompactKeywords(cleanQuery)} official paper`,
              `${extractCompactKeywords(cleanQuery)} 課題 比較 事例`,
            ]
      ).slice(0, perspectiveCount);

      const [multiHopLists, mapsRes, gsRes, gsBroadRes] = await Promise.all([
        Promise.all(plannedQueries.map((pq) => fetchDirectWebArticles(pq, targetLanguage))),
        mapsPromise,
        gsOfficialPromise,
        gsBroadPromise,
      ]);

      const groundingSources: { title: string; url: string; domain: string; snippet: string }[] = [];
      for (const gsItem of [gsRes, gsBroadRes]) {
        if (!gsItem) continue;
        const chunks = (gsItem.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
        const resolved = await Promise.all(
          chunks.filter((c) => c.web?.uri).slice(0, 8).map(async (c) => {
            const realUrl = (await resolveRealUrl(c.web.uri)) || c.web.uri;
            if (!isSafeExternalUrl(realUrl) || isGoogleSearchOrRedirectUrl(realUrl)) return null;
            return {
              title: String(c.web.title || extractDomain(realUrl)),
              url: realUrl,
              domain: extractDomain(realUrl),
              snippet: `${c.web.title || ''} に関する公式・関連資料`,
            };
          })
        );
        for (const item of resolved) {
          if (item) groundingSources.push(item);
        }
      }

      const candidateMap = new Map<string, any>();
      for (const gs of groundingSources) {
        if (!candidateMap.has(gs.url)) {
          candidateMap.set(gs.url, {
            title: gs.title,
            url: gs.url,
            domain: gs.domain,
            source: gs.domain,
            snippet: gs.snippet,
            year: '2026',
            sourceType: 'official' as const,
          });
        }
      }
      for (const item of [hop1Articles, ...multiHopLists].flat()) {
        if (!candidateMap.has(item.url)) {
          candidateMap.set(item.url, item);
        }
      }

      const candidates = Array.from(candidateMap.values());
      if (clientClosed) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (candidates.length === 0) {
        sendEvent('error', {
          message: '指定テーマの公開Web資料を取得できませんでした。キーワードを変えて再試行してください。',
        });
        if (!res.writableEnded) res.end();
        return;
      }

      sendEvent('step', {
        id: 'chain_search',
        status: 'done',
        label: `多角的なWeb資料収集完了（${candidates.length}件の候補を発見）`,
      });

      sendEvent('step', {
        id: 'score_extract',
        status: 'running',
        label: '公式サイト・論文の信頼性評価と本文書抜・図表抽出中',
      });

      const decisionScores = await scoreSourcesWithDecisionApi(cleanQuery, candidates, scoreLimit);

      const scoredCandidates = candidates
        .map((c) => {
          const sc = decisionScores.get(c.url);
          return {
            ...c,
            authorityScore: sc?.authorityScore ?? (c.sourceType === 'paper' || c.sourceType === 'official' ? 84 : 68),
            isOfficialOrPaper:
              sc?.isOfficialOrPaper ?? (c.sourceType === 'paper' || c.sourceType === 'official'),
          };
        })
        .sort((a, b) => {
          const offDiff = (b.isOfficialOrPaper ? 1 : 0) - (a.isOfficialOrPaper ? 1 : 0);
          if (offDiff !== 0) return offDiff;
          return b.authorityScore - a.authorityScore;
        });

      const topSources = scoredCandidates.slice(0, sourceLimit);
      const [pageExtracts, webImagesFallback] = await Promise.all([
        Promise.all(
          topSources.map(async (src) => {
            const { plainText, pageTitle, pageDescription, imageUrls } = await fetchPageDetailsAndFigures(src.url);
            return {
              src,
              plainText: plainText || src.snippet,
              pageTitle: pageTitle || src.title,
              pageDescription: pageDescription || src.snippet,
              imageUrls,
            };
          })
        ),
        fetchWebImagesForQuery(cleanQuery, targetLanguage, 14).catch(() => [] as PictureItem[]),
      ]);

      const candidateFigurePool: PictureItem[] = [];
      const seenPoolUrls = new Set<string>();
      pageExtracts.forEach((entry, sIdx) => {
        for (let fIdx = 0; fIdx < Math.min(3, entry.imageUrls.length); fIdx++) {
          const fig = entry.imageUrls[fIdx];
          const norm = fig.imageUrl.trim().toLowerCase();
          if (seenPoolUrls.has(norm)) continue;
          seenPoolUrls.add(norm);
          candidateFigurePool.push({
            id: `rf-page-${sIdx}-${fIdx}`,
            title:
              fig.caption ||
              (fig.alt && fig.alt.length > 4 && fig.alt !== '記事アイキャッチ・図版' && fig.alt !== 'Web資料内の図版'
                ? fig.alt
                : `${entry.pageTitle} の解説図版`),
            imageUrl: fig.imageUrl,
            thumbnailUrl: fig.imageUrl,
            sourceTitle: entry.pageTitle,
            sourceUrl: entry.src.url,
            domain: entry.src.domain,
            sourceDescription: entry.pageDescription,
            caption: fig.caption || fig.alt,
          });
        }
      });
      for (const img of webImagesFallback) {
        const norm = img.imageUrl.trim().toLowerCase();
        if (seenPoolUrls.has(norm)) continue;
        seenPoolUrls.add(norm);
        candidateFigurePool.push(img);
      }

      const curatedReportPictures = await filterAndRankImagesWithGemini({
        query: cleanQuery,
        targetLanguage,
        images: candidateFigurePool,
        maxResults: 4,
        minScore: 55,
      });

      const collectedFigures: ReportFigure[] = curatedReportPictures.map((img, idx) => ({
        id: `fig-${idx + 1}`,
        imageUrl: img.imageUrl || img.thumbnailUrl,
        caption: img.title || `${cleanQuery} に関する図版・写真`,
        sourceTitle: img.sourceTitle || img.domain,
        sourceUrl: img.sourceUrl || img.imageUrl,
        fallbackDiagramType: idx % 2 === 0 ? 'architecture' : 'process',
      }));

      const sourceCorpus = pageExtracts
        .map(
          (p, idx) =>
            `[SOURCE_${idx + 1}]
TITLE: ${p.src.title}
URL: ${p.src.url}
DOMAIN: ${p.src.domain}
CATEGORY: ${p.src.sourceType} (Authority: ${p.src.authorityScore}%)
CONTENT_EXCERPT: ${p.plainText.slice(0, 900)}`
        )
        .join('\n\n');

      sendEvent('step', {
        id: 'score_extract',
        status: 'done',
        label: '公式サイト・論文の精査と図表・本文書抜完了',
        detail: `上位 ${topSources.length} 件の公式・論文ソースと ${collectedFigures.length} 点の図版を抽出`,
      });

      sendEvent('step', {
        id: 'synthesize',
        status: 'running',
        label: 'レベル別レポート構成と専門用語補足を執筆中',
      });

      const levelInstruction =
        expertiseLevel === 'beginner'
          ? '読者は初学者・非専門家です。専門用語はかみ砕いて日常の比喩や分かりやすい言い換えを使い、基礎から順序立ててスッキリ説明してください。glossaryに主要な専門用語の丁寧な解説を入れてください。'
          : expertiseLevel === 'expert'
          ? '読者は専門家・実務研究者です。アーキテクチャ・仕様・定量条件・技術的トレードオフを正確に踏み込んで構成してください。'
          : '読者は実務担当者です。全体像・主要メカニズム・導入のメリットと留意点をバランス良く明快に整理してください。';

      const synthesisPrompt = `あなたは調査ドキュメント編集AI「Axovara」です。
以下の調査データ・添付資料・ユーザーからの確認質問への回答をもとに、指定言語（${langLabel}）で構造化JSONを出力してください。

【調査テーマ】: ${cleanQuery}
【ユーザー回答】:
${clarificationsText || '（質問スキップ：標準構成で作成）'}
${fileContext ? `\n【アップロード資料（${fileName}）からの情報】:\n${String(fileContext).slice(0, 1600)}` : ''}
${mapsRes.summaryText ? `\n【Google Maps地域参照情報】:\n${mapsRes.summaryText.slice(0, 600)}` : ''}
【説明レベル方針】: ${levelInstruction}

【収集された実在公式サイト・論文データ】:
${sourceCorpus}

【絶対遵守ルール】
1. **report（調査結果タブ用）**:
   - title, executiveSummary, sections (3〜4セクション: heading, body, keyTakeaway) は、Webの内容を分かりやすく言い換えたり整理して、非常に読みやすくスッキリした文章にすること。
   - **レポート本文（title, executiveSummary, sections）の中には、引用番号 [1] や「出典:〜」「https://〜」などの引用源表記を一切入れないこと！**
   - glossary: 本文に登場する専門用語のわかりやすい補足解説（3〜5個）。
2. **citations（引用元タブ用）**:
   - 上記で参照した各サイトについて、元の title、url、および **実際に参考にした部分の書抜（excerpt：本文から抜粋・要約した具体的記述 70〜150字）** を配列で返すこと。
3. **figureCaptions**: 抽出済み図版 ${collectedFigures.length} 点について、テーマに沿った分かりやすい図タイトル（${langLabel}）を提案（${collectedFigures.length}個以内）。`;

      const synthRes = await generateContentWithFallback({
        primaryModel: 'gemini-4-hydrogen',
        primaryTimeoutMs: 22000,
        contents: synthesisPrompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    heading: { type: Type.STRING },
                    body: { type: Type.STRING },
                    keyTakeaway: { type: Type.STRING },
                  },
                  required: ['heading', 'body'],
                },
              },
              glossary: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    term: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ['term', 'explanation'],
                },
              },
              citations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    url: { type: Type.STRING },
                    title: { type: Type.STRING },
                    excerpt: { type: Type.STRING },
                  },
                  required: ['url', 'title', 'excerpt'],
                },
              },
              figureCaptions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['title', 'executiveSummary', 'sections', 'glossary', 'citations'],
          },
        },
      });

      const parsedReport = parseJsonFromText<any>(synthRes.text || '') || {};

      const rawSections = Array.isArray(parsedReport.sections) ? parsedReport.sections : [];
      const cleanSections = rawSections
        .filter((sec: any) => sec && (sec.heading || sec.body))
        .map((sec: any, idx: number) => ({
          id: `sec-${idx + 1}`,
          heading: stripCitationsFromReportText(String(sec.heading || `セクション ${idx + 1}`)),
          body: stripCitationsFromReportText(String(sec.body || '')),
          keyTakeaway: sec.keyTakeaway ? stripCitationsFromReportText(String(sec.keyTakeaway)) : undefined,
        }));
      if (cleanSections.length === 0) {
        cleanSections.push({
          id: 'sec-1',
          heading: `${cleanQuery} の概要`,
          body: stripCitationsFromReportText(
            String(parsedReport.executiveSummary || `「${cleanQuery}」に関する収集資料を整理しました。`)
          ),
          keyTakeaway: undefined,
        });
      }

      const aiCitations: any[] = Array.isArray(parsedReport.citations) ? parsedReport.citations : [];
      const citationByUrl = new Map<string, CitationItem>();

      topSources.forEach((src, idx) => {
        const matched = aiCitations.find((c) => c.url === src.url) || aiCitations[idx];
        const fallbackExcerpt = pageExtracts[idx]?.plainText?.slice(0, 180) || src.snippet;
        citationByUrl.set(src.url, {
          id: `cit-${idx + 1}`,
          title: String(src.title || matched?.title || src.domain),
          url: src.url,
          domain: src.domain,
          sourceCategory: src.sourceType,
          authorityScore: src.authorityScore,
          isOfficialOrPaper: src.isOfficialOrPaper,
          excerpt: String(matched?.excerpt || fallbackExcerpt || src.snippet).slice(0, 260),
        });
      });

      for (let i = 0; i < mapsRes.mapPlaces.length; i++) {
        const mp = mapsRes.mapPlaces[i];
        if (!citationByUrl.has(mp.uri)) {
          citationByUrl.set(mp.uri, {
            id: `cit-map-${i + 1}`,
            title: `${mp.title} (Google Maps)`,
            url: mp.uri,
            domain: 'maps.google.com',
            sourceCategory: 'maps',
            authorityScore: 90,
            isOfficialOrPaper: true,
            excerpt: (mp.reviewSnippets && mp.reviewSnippets[0]) || 'Google Mapsの公式地点情報・レビュー参照',
          });
        }
      }

      const finalCitations = sortCitationsByAuthority(Array.from(citationByUrl.values()));

      const figCaptions: string[] = Array.isArray(parsedReport.figureCaptions) ? parsedReport.figureCaptions : [];
      const finalFigures: ReportFigure[] = collectedFigures.map((fig, idx) => ({
        ...fig,
        caption: figCaptions[idx] || fig.caption,
      }));
      if (finalFigures.length === 0 && topSources[0]) {
        finalFigures.push({
          id: 'fig-diagram-1',
          caption: `${cleanQuery} の構造と主要要素の関係図`,
          sourceTitle: topSources[0].title,
          sourceUrl: topSources[0].url,
          fallbackDiagramType: 'architecture',
        });
      }

      const seedSlice = topSources.slice(0, 6);
      const initialChainNodes = seedSlice.map((src, idx) => ({
        id: `chain-seed-${Date.now()}-${idx}`,
        parentId: null,
        depth: 1,
        title: src.title,
        url: src.url,
        domain: src.domain,
        source: src.source,
        relationType: (src.sourceType === 'paper'
          ? 'deep_dive'
          : idx % 2 === 0
          ? 'prerequisite'
          : 'application') as any,
        relationReason:
          src.isOfficialOrPaper
            ? `「${cleanQuery}」に関する高信頼の公式・学術一次情報として連鎖抽出`
            : `「${cleanQuery}」の実践・応用事例として連鎖抽出`,
        snippet: src.snippet.slice(0, 180),
        keyPoints: [pageExtracts[idx]?.plainText?.slice(0, 90) || src.snippet.slice(0, 90)],
        nextKeywords: [cleanQuery, src.domain],
        similarityScore: src.authorityScore,
      }));

      if (seedSlice.length > 0 && !clientClosed) {
        try {
          const textsToEmbed = [
            cleanQuery.slice(0, 800),
            ...seedSlice.map((s) => `${s.title}\n${s.snippet}`.slice(0, 800)),
          ];
          const embedRes = await withTimeout(
            ai.models.embedContent({
              model: 'gemini-embedding-2',
              contents: textsToEmbed.map((t) => ({ parts: [{ text: t }] })),
            }),
            4000,
            'ResearchFlow embedContent'
          );
          const embeddings = embedRes.embeddings || [];
          const queryVec = embeddings[0]?.values || [];
          if (queryVec.length > 0) {
            initialChainNodes.forEach((node, idx) => {
              const vec = embeddings[1 + idx]?.values;
              if (vec) {
                node.similarityScore = similarityToPercent(cosineSimilarity(queryVec, vec));
              }
            });
          }
        } catch {
          // Retain authorityScore fallback gracefully
        }
      }

      const finalReport: ResearchReport = {
        id: `report-${Date.now()}`,
        query: cleanQuery,
        expertiseLevel,
        title: stripCitationsFromReportText(String(parsedReport.title || `${cleanQuery} 調査レポート`)),
        executiveSummary: stripCitationsFromReportText(
          String(parsedReport.executiveSummary || `「${cleanQuery}」に関する調査結果です。`)
        ),
        sections: cleanSections,
        glossary: Array.isArray(parsedReport.glossary) ? parsedReport.glossary : [],
        figures: finalFigures,
        citations: finalCitations,
        mapPlaces: mapsRes.mapPlaces,
        chainNodes: initialChainNodes,
        attachedFileName: fileName || undefined,
        createdAt: Date.now(),
      };

      recordRecentSearch(cleanQuery, decisionIntent.topicDomain, finalReport.executiveSummary.slice(0, 80));

      sendEvent('step', {
        id: 'synthesize',
        status: 'done',
        label: 'レベル別レポート・図表・引用元の構築完了',
      });

      sendEvent('report', { report: finalReport });
      sendEvent('done', { ok: true });
      if (!res.writableEnded) res.end();
    } catch (err: any) {
      console.error('[ResearchFlow] Error:', err?.message);
      sendEvent('error', { message: err?.message || '調査フローの実行中にエラーが発生しました。' });
      if (!res.writableEnded) res.end();
    } finally {
      stopKeepalive();
    }
  });

  // 12. Translate a structured ResearchReport into targetLanguage
  app.post('/api/translate-report', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    const { targetLanguage = 'en', report } = req.body as {
      targetLanguage: SupportedLanguageCode;
      report?: ResearchReport;
    };
    if (!report) {
      return res.status(400).json({ error: 'Report is required' });
    }
    const langLabel = getTargetLanguageInstruction(targetLanguage);

    try {
      const compactPayload = {
        title: report.title,
        executiveSummary: report.executiveSummary,
        sections: report.sections.map((s) => ({
          id: s.id,
          heading: s.heading,
          body: s.body,
          keyTakeaway: s.keyTakeaway || '',
        })),
        glossary: report.glossary,
        figures: report.figures.map((f) => ({ id: f.id, caption: f.caption })),
        citations: report.citations.map((c) => ({ id: c.id, excerpt: c.excerpt })),
      };

      const response = await generateContentWithFallback({
        primaryModel: 'gemini-3.5-flash-lite',
        contents: `Translate the following structured research report JSON accurately into ${langLabel}. Keep all "id" and "term" identifiers clear and natural. Return valid JSON only.\n\n${JSON.stringify(compactPayload)}`,
        config: {
          responseMimeType: 'application/json',
        },
      });

      const parsed = parseJsonFromText<any>(response.text || '');
      if (!parsed) {
        return res.status(500).json({ error: 'Failed to parse translated report' });
      }

      const translatedReport: ResearchReport = {
        ...report,
        title: parsed.title || report.title,
        executiveSummary: stripCitationsFromReportText(parsed.executiveSummary || report.executiveSummary),
        sections: report.sections.map((orig) => {
          const match = (parsed.sections || []).find((s: any) => s.id === orig.id);
          return match
            ? {
                ...orig,
                heading: stripCitationsFromReportText(match.heading || orig.heading),
                body: stripCitationsFromReportText(match.body || orig.body),
                keyTakeaway: match.keyTakeaway ? stripCitationsFromReportText(match.keyTakeaway) : orig.keyTakeaway,
              }
            : orig;
        }),
        glossary: Array.isArray(parsed.glossary) ? parsed.glossary : report.glossary,
        figures: report.figures.map((orig) => {
          const match = (parsed.figures || []).find((f: any) => f.id === orig.id);
          return match ? { ...orig, caption: match.caption || orig.caption } : orig;
        }),
        citations: report.citations.map((orig) => {
          const match = (parsed.citations || []).find((c: any) => c.id === orig.id);
          return match ? { ...orig, excerpt: match.excerpt || orig.excerpt } : orig;
        }),
      };

      return res.json({ report: translatedReport });
    } catch (err: any) {
      console.error('[TranslateReport] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Report translation failed' });
    }
  });

  // 13. Synthesize Unified Summary Report from Action Canvas
  app.post('/api/canvas/synthesize-report', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    const { items = [], targetLanguage = 'ja' } = req.body as {
      items?: any[];
      targetLanguage?: SupportedLanguageCode;
    };
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one item in Action Canvas is required' });
    }
    const langLabel = getTargetLanguageInstruction(targetLanguage);

    try {
      const corpus = items
        .slice(0, 12)
        .map((item, idx) => {
          if (item.savedReport) {
            const secSummary = (item.savedReport.sections || [])
              .map((s: any) => `${s.heading}: ${s.body.slice(0, 350)}`)
              .join('\n');
            return `[保存レポート ${idx + 1}] ${item.title}\n要約: ${item.savedReport.executiveSummary}\n${secSummary}`;
          }
          return `[保存知見 ${idx + 1}] ${item.title} (${item.source})\n内容: ${item.snippet}\n要点: ${(item.keyPoints || []).join(' / ')}`;
        })
        .join('\n\n---\n\n');

      const response = await generateContentWithFallback({
        primaryModel: 'gemini-4-hydrogen',
        contents: `あなたは統合リサーチ編集AIです。
ユーザーがアクション・キャンバスに収集した複数の調査結果・知見レポートを統合し、${langLabel} でダウンロード可能な「総合要約レポート（Markdown形式）」を作成してください。

【収集データ】:
${corpus}

【出力構成（Markdown）】:
# 総合要約レポート
## 1. 全体エグゼクティブサマリー
## 2. 横断的な重要ポイント・共通知見
## 3. 各テーマ別の比較・整理
## 4. 今後の推奨アクションステップ

注意: スッキリ読みやすく整理し、曖昧な表現を避けて具体的にまとめてください。`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      return res.json({
        title: `Axovara 統合要約レポート（${items.length}件統合）`,
        reportMarkdown: (response.text || '').trim(),
      });
    } catch (err: any) {
      console.error('[CanvasSynthesize] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Canvas synthesis failed' });
    }
  });

  // 14. AXOVARA [PICTURES]: Search images with "+1 keyword" sub-tabs, source-page analysis & Gemini classification
  app.post('/api/pictures', async (req: Request, res: Response) => {
    const { query = '', targetLanguage = 'ja' } = req.body as {
      query?: string;
      targetLanguage?: SupportedLanguageCode;
    };
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      return res.status(400).json({ error: 'Picture search keyword is required' });
    }
    const langLabel = getTargetLanguageInstruction(targetLanguage);

    try {
      let addedWords: string[] = [];
      let englishBaseQuery = '';
      let englishAddedWords: string[] = [];

      const planPromise = hasGeminiKey()
        ? withTimeout(
            generateContentWithFallback({
              primaryModel: 'gemini-3.5-flash-lite',
              contents: `画像検索キーワード「${cleanQuery}」に対して、以下のJSONを生成してください:
1. addedKeywords: 後ろに「単語を1つだけ」足して画像を探しやすくする追加キーワードを5〜6個（重複なし、言語: ${langLabel}）。
   例: 入力が「富士山」なら ["絶景", "夜景", "歴史", "図解", "浮世絵", "紅葉"] のように1語だけ返す。
2. englishBaseQuery: 「${cleanQuery}」を表す簡潔な英語の検索語（例: 富士山 -> "Mount Fuji", 量子コンピュータ -> "quantum computer"）。すでに英語ならそのまま。
3. englishAddedKeywords: addedKeywords と同じ順番・同じ個数に対応する英語の1語（例: ["scenic view", "night view", "history", "diagram", "ukiyo-e", "autumn"]）。`,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    addedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                    englishBaseQuery: { type: Type.STRING },
                    englishAddedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['addedKeywords', 'englishBaseQuery', 'englishAddedKeywords'],
                },
              },
            }),
            5500,
            'Pictures tab & translation plan'
          ).catch(() => null)
        : Promise.resolve(null);

      const gsPagesPromise =
        hasGeminiKey() && isGoogleSearchQuotaAvailable()
          ? withTimeout(
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: `Search the web using googleSearch for authoritative visual pages, official photo galleries, encyclopedia articles, and diagram/infographic pages specifically about "${cleanQuery}".`,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  tools: [{ googleSearch: {} }],
                },
              }),
              8500,
              'Pictures googleSearch pages'
            ).catch((err: any) => {
              markGoogleSearchQuotaError(err);
              return null;
            })
          : Promise.resolve(null);

      const bingBasePromise = Promise.all([
        fetchBingRssItems(cleanQuery, 1, targetLanguage).catch(() => []),
        fetchBingRssItems(cleanQuery, 11, targetLanguage).catch(() => []),
      ]).then(([a, b]) => [...a, ...b]);

      const [tabPlan, gsPagesRes, bingBasePages] = await Promise.all([
        planPromise,
        gsPagesPromise,
        bingBasePromise,
      ]);

      if (tabPlan?.text) {
        const parsed = parseJsonFromText<{
          addedKeywords?: string[];
          englishBaseQuery?: string;
          englishAddedKeywords?: string[];
        }>(tabPlan.text);
        if (parsed?.englishBaseQuery) {
          englishBaseQuery = String(parsed.englishBaseQuery).trim();
        }
        if (Array.isArray(parsed?.addedKeywords)) {
          const engList = Array.isArray(parsed.englishAddedKeywords) ? parsed.englishAddedKeywords : [];
          const seenW = new Set<string>();
          parsed.addedKeywords.forEach((rawW, idx) => {
            const w = String(rawW || '').trim();
            if (w && w.toLowerCase() !== cleanQuery.toLowerCase() && !seenW.has(w.toLowerCase())) {
              seenW.add(w.toLowerCase());
              if (addedWords.length < 6) {
                addedWords.push(w);
                englishAddedWords.push(String(engList[idx] || '').trim());
              }
            }
          });
        }
      }

      if (addedWords.length === 0) {
        addedWords = targetLanguage === 'ja'
          ? ['全体', '図解', '仕組み', '歴史', '最新']
          : ['overview', 'diagram', 'architecture', 'history', 'latest'];
        englishAddedWords = ['overview', 'diagram', 'architecture', 'history', 'latest'];
      }

      const rawVisualPages: { url: string; title: string; snippet?: string }[] = [];
      if (gsPagesRes) {
        const chunks = (gsPagesRes.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
        const resolved = await Promise.all(
          chunks.filter((c) => c.web?.uri).slice(0, 12).map(async (c) => {
            const realUrl = (await resolveRealUrl(c.web.uri)) || c.web.uri;
            if (!isSafeExternalUrl(realUrl) || isGoogleSearchOrRedirectUrl(realUrl)) return null;
            return {
              url: realUrl,
              title: String(c.web.title || cleanQuery),
            };
          })
        );
        for (const pg of resolved) {
          if (pg && !rawVisualPages.some((g) => g.url === pg.url)) {
            rawVisualPages.push(pg);
          }
        }
      }
      for (const b of bingBasePages) {
        if (!rawVisualPages.some((g) => g.url === b.url)) {
          rawVisualPages.push({ url: b.url, title: b.title, snippet: b.snippet });
        }
      }

      // Analyze hosting page titles & snippets via Gemini BEFORE scraping images
      const verifiedVisualPages = await selectRelevantVisualPagesWithGemini({
        query: cleanQuery,
        addedKeywords: addedWords,
        pages: rawVisualPages,
        maxPages: 12,
      });

      const tabSpecs = [
        {
          id: 'tab-base',
          addedKeyword: '',
          query: cleanQuery,
          label: cleanQuery,
          englishQuery: englishBaseQuery,
          limit: 34,
          candidatePages: verifiedVisualPages,
        },
        ...addedWords.map((word, idx) => {
          const engWord = englishAddedWords[idx] || '';
          const engCombined =
            englishBaseQuery && engWord ? `${englishBaseQuery} ${engWord}` : englishBaseQuery;
          return {
            id: `tab-${idx + 1}`,
            addedKeyword: word,
            query: `${cleanQuery} ${word}`,
            label: `${cleanQuery} ${word}`,
            englishQuery: engCombined,
            limit: 24,
            candidatePages: verifiedVisualPages.slice(0, 5),
          };
        }),
      ];

      const rawTabsImages: PictureItem[][] = new Array(tabSpecs.length).fill([]);
      // Wave 0: Fetch base tab in full mode (scraped Gemini-verified pages + Wikipedia + Commons + Openverse)
      rawTabsImages[0] = await fetchWebImagesForQuery(tabSpecs[0].query, targetLanguage, tabSpecs[0].limit, {
        page: 1,
        englishQuery: tabSpecs[0].englishQuery,
        addedKeyword: tabSpecs[0].addedKeyword,
        candidatePages: tabSpecs[0].candidatePages,
        mode: 'full',
      });

      // Waves 1 & 2: Fetch specialized sub-tabs in gentle waves of 3 with focused mode to avoid Wikimedia 429 bursts
      for (let start = 1; start < tabSpecs.length; start += 3) {
        const wave = tabSpecs.slice(start, start + 3);
        const waveRes = await Promise.all(
          wave.map((spec) =>
            fetchWebImagesForQuery(spec.query, targetLanguage, spec.limit, {
              page: 1,
              englishQuery: spec.englishQuery,
              addedKeyword: spec.addedKeyword,
              candidatePages: spec.candidatePages,
              mode: 'focused',
            })
          )
        );
        waveRes.forEach((imgs, offset) => {
          rawTabsImages[start + offset] = imgs;
        });
      }

      // Build unified deduplicated candidate pool preserving original tab affinity
      const pooledImages: PictureItem[] = [];
      const seenPoolUrl = new Set<string>();
      const directPoolByTab = new Map<string, PictureItem[]>();

      rawTabsImages.forEach((imgs, idx) => {
        const spec = tabSpecs[idx];
        directPoolByTab.set(spec.id, imgs);
        for (const im of imgs) {
          const norm = im.imageUrl.trim().toLowerCase();
          if (!seenPoolUrl.has(norm)) {
            seenPoolUrl.add(norm);
            pooledImages.push(im);
          }
        }
      });

      // Classify & filter images across all tabs with Gemini by analyzing hosting page names + image context
      const judgments = await classifyPicturePoolAcrossTabsWithGemini({
        baseQuery: cleanQuery,
        englishBaseQuery,
        tabs: tabSpecs.map((s) => ({ id: s.id, addedKeyword: s.addedKeyword, query: s.query })),
        poolImages: pooledImages,
        targetLanguage,
      });

      const baseTabImages = applyGeminiImageJudgments(pooledImages, judgments, {
        query: cleanQuery,
        extraMatchQuery: englishBaseQuery,
        targetTabId: 'tab-base',
        minScore: 48,
        maxResults: 32,
      });

      const tabs: PictureTabGroup[] = tabSpecs.map((spec) => {
        if (spec.id === 'tab-base') {
          return {
            id: spec.id,
            label: spec.label,
            addedKeyword: spec.addedKeyword,
            query: spec.query,
            images: baseTabImages,
            page: 1,
            hasMore: true,
          };
        }

        const directList = directPoolByTab.get(spec.id) || [];
        const combinedForTab = [...directList];
        const seenComb = new Set(combinedForTab.map((c) => c.imageUrl.trim().toLowerCase()));
        for (const p of pooledImages) {
          const norm = p.imageUrl.trim().toLowerCase();
          if (!seenComb.has(norm)) {
            seenComb.add(norm);
            combinedForTab.push(p);
          }
        }

        let curatedTabImages = applyGeminiImageJudgments(combinedForTab, judgments, {
          query: cleanQuery,
          addedKeyword: spec.addedKeyword,
          extraMatchQuery: spec.englishQuery || englishBaseQuery,
          targetTabId: spec.id,
          minScore: 48,
          maxResults: 26,
        });

        // If a specialized sub-tab still has < 6 items, supplement ONLY with high-relevance (>=68) base images
        if (curatedTabImages.length < 6 && baseTabImages.length > 0) {
          const existing = new Set(curatedTabImages.map((im) => im.imageUrl.trim().toLowerCase()));
          const highRelevanceBase = baseTabImages.filter((b) => (b.relevanceScore ?? 60) >= 68);
          for (const bImg of highRelevanceBase) {
            if (curatedTabImages.length >= 10) break;
            const norm = bImg.imageUrl.trim().toLowerCase();
            if (!existing.has(norm)) {
              existing.add(norm);
              curatedTabImages.push({
                ...bImg,
                id: `${bImg.id}-rel-${spec.id}`,
              });
            }
          }
        }

        return {
          id: spec.id,
          label: spec.label,
          addedKeyword: spec.addedKeyword,
          query: spec.query,
          images: curatedTabImages,
          page: 1,
          hasMore: true,
        };
      });

      recordRecentSearch(
        cleanQuery,
        'PICTURES 画像検索',
        `${tabs.length}タブの画像・図解を取得`,
        'pictures'
      );

      return res.json({
        query: cleanQuery,
        tabs,
      });
    } catch (err: any) {
      console.error('[Pictures] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Picture search failed' });
    }
  });

  // 14b. AXOVARA [PICTURES]: Add a custom "+1 keyword" tab OR load more images for an existing tab
  app.post('/api/pictures/tab', async (req: Request, res: Response) => {
    const {
      baseQuery = '',
      addedKeyword = '',
      targetLanguage = 'ja',
      page = 1,
      excludeUrls = [],
    } = req.body as {
      baseQuery?: string;
      addedKeyword?: string;
      targetLanguage?: SupportedLanguageCode;
      page?: number;
      excludeUrls?: string[];
    };
    const cleanBase = String(baseQuery || '').trim();
    const cleanAdded = String(addedKeyword || '').trim();
    const pageNum = Math.max(1, Number(page) || 1);

    if (!cleanBase || (!cleanAdded && pageNum === 1)) {
      return res.status(400).json({ error: 'Base query and added keyword are required' });
    }
    const combinedQuery = cleanAdded ? `${cleanBase} ${cleanAdded}` : cleanBase;

    try {
      let englishQuery = '';
      const trPromise =
        hasGeminiKey() && /[^\x00-\x7F]/.test(combinedQuery)
          ? withTimeout(
              generateContentWithFallback({
                primaryModel: 'gemini-3.5-flash-lite',
                contents: `Translate the image search query "${combinedQuery}" into a concise natural English image-search phrase (max 5 words). Return only JSON {"englishQuery": "..."}.`,
                config: {
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: { englishQuery: { type: Type.STRING } },
                    required: ['englishQuery'],
                  },
                },
              }),
              3200,
              'Pictures tab english translation'
            ).catch(() => null)
          : Promise.resolve(null);

      const bingTabPromise = fetchBingRssItems(combinedQuery, (pageNum - 1) * 10 + 1, targetLanguage).catch(
        () => []
      );

      const [trRes, bingTabPages] = await Promise.all([trPromise, bingTabPromise]);
      if (trRes?.text) {
        const parsed = parseJsonFromText<{ englishQuery?: string }>(trRes.text);
        if (parsed?.englishQuery) englishQuery = String(parsed.englishQuery).trim();
      }

      const verifiedTabPages = await selectRelevantVisualPagesWithGemini({
        query: cleanBase,
        addedKeywords: cleanAdded ? [cleanAdded] : undefined,
        pages: bingTabPages.map((b) => ({ url: b.url, title: b.title, snippet: b.snippet })),
        maxPages: 8,
      });

      const safeExcludes = Array.isArray(excludeUrls) ? excludeUrls.slice(0, 200) : [];
      const rawPool = await fetchWebImagesForQuery(combinedQuery, targetLanguage, 36, {
        page: pageNum,
        englishQuery,
        addedKeyword: cleanAdded,
        excludeUrls: safeExcludes,
        candidatePages: verifiedTabPages,
      });

      if (rawPool.length < 12 && cleanAdded) {
        const extraExcludes = [...safeExcludes, ...rawPool.map((i) => i.imageUrl)];
        const extra = await fetchWebImagesForQuery(cleanBase, targetLanguage, 22, {
          page: pageNum,
          englishQuery: englishQuery ? englishQuery.split(' ').slice(0, -1).join(' ') : '',
          addedKeyword: cleanAdded,
          excludeUrls: extraExcludes,
        });
        const seen = new Set(rawPool.map((img) => img.imageUrl.trim().toLowerCase()));
        for (const item of extra) {
          if (!seen.has(item.imageUrl.trim().toLowerCase())) {
            seen.add(item.imageUrl.trim().toLowerCase());
            rawPool.push(item);
          }
        }
      }

      const images = await filterAndRankImagesWithGemini({
        query: cleanBase,
        addedKeyword: cleanAdded || undefined,
        englishQuery,
        targetLanguage,
        images: rawPool,
        maxResults: 26,
        minScore: 48,
      });

      const tab: PictureTabGroup = {
        id: `tab-custom-${Date.now()}`,
        label: combinedQuery,
        addedKeyword: cleanAdded,
        query: combinedQuery,
        images,
        page: pageNum,
        hasMore: images.length >= 4 && pageNum < 6,
      };
      return res.json({ tab });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load custom picture tab' });
    }
  });

  // 15. AXOVARA [WORDS]: Dictionary & Terminology Lookup (word, phonetics, meaning, examples, citations)
  app.post('/api/words', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    const { query = '', targetLanguage = 'ja' } = req.body as {
      query?: string;
      targetLanguage?: SupportedLanguageCode;
    };
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      return res.status(400).json({ error: 'Word or term is required' });
    }
    const langLabel = getTargetLanguageInstruction(targetLanguage);

    try {
      const groundingPromise = fetchDictionaryAndEncyclopediaGrounding(cleanQuery, targetLanguage);
      const gsPromise = isGoogleSearchQuotaAvailable()
        ? withTimeout(
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Find accurate dictionary definitions, pronunciation (IPA/phonetics), authentic usage examples, and authoritative reference sources for "${cleanQuery}".`,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                tools: [{ googleSearch: {} }],
              },
            }),
            6500,
            'Words googleSearch'
          ).catch((err: any) => {
            markGoogleSearchQuotaError(err);
            return null;
          })
        : Promise.resolve(null);

      const [dictSources, gsRes] = await Promise.all([groundingPromise, gsPromise]);

      const extraSources: { title: string; url: string; domain: string; excerpt: string }[] = [];
      if (gsRes) {
        const chunks = (gsRes.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
        const resolved = await Promise.all(
          chunks.filter((c) => c.web?.uri).slice(0, 5).map(async (c) => {
            const realUrl = (await resolveRealUrl(c.web.uri)) || c.web.uri;
            if (!isSafeExternalUrl(realUrl) || isGoogleSearchOrRedirectUrl(realUrl)) return null;
            return {
              title: String(c.web.title || extractDomain(realUrl)),
              url: realUrl,
              domain: extractDomain(realUrl),
              excerpt: (gsRes.text || '').slice(0, 180) || `${c.web.title} の用語解説・用例`,
            };
          })
        );
        for (const r of resolved) {
          if (r && !dictSources.some((d) => d.url === r.url)) {
            extraSources.push(r);
          }
        }
      }

      const allSources = [...dictSources, ...extraSources].slice(0, 8);
      const sourceContext = allSources
        .map(
          (s, i) =>
            `[${i + 1}] ${s.title} (${s.url})\n抜粋: ${s.excerpt}${
              'phoneticHint' in s && s.phoneticHint ? `\n発音記号ヒント: ${s.phoneticHint}` : ''
            }${
              'examplesHint' in s && Array.isArray(s.examplesHint) && s.examplesHint.length > 0
                ? `\n例文ヒント: ${s.examplesHint.join(' / ')}`
                : ''
            }`
        )
        .join('\n\n');

      const synthesisRes = await generateContentWithFallback({
        primaryModel: 'gemini-3.5-flash-lite',
        contents: `あなたはわかりやすい辞書・用語解説AI「Axovara [WORDS]」です。
ユーザーが調べた単語・用語「${cleanQuery}」について、${langLabel} で以下の構造化JSON（entries配列: メインの語 1件＋関連性の高い重要語があれば最大2件追加、計1〜3件）を作成してください。

【参照できる実在辞書・Web情報】:
${sourceContext || '一般的な確立された言語・辞書知識および参考リンクを参照'}

【各エントリの必須項目】
- word: 単語・用語（例: ephemeral, レジリエンス）
- readingOrPartOfSpeech: 品詞や読み・分野（例: 形容詞 · 英語 / 名詞 · IT）
- phonetics: 発音記号（英語・外来語ならIPA記号 /ɪˈfem.ər.əl/ や /ˈkɒn.tekst/、日本語用語なら読みかな・アクセントガイド例: /りょうし・もつれ/）
- meaning: やさしく端的な意味の説明（専門用語をかみ砕いてわかりやすく）
- detailedMeanings: ニュアンスの違いや複数の意味がある場合の補足リスト（2〜3個）
- examples: 実際の使い方がわかる自然な例文（2〜3個、{ sentence: 例文, translation: 意味・日本語訳 }）
- citations: 上記の【参照できる実在辞書・Web情報】の中から、実際に引用した実在URLのみを含めること（URLを創作しないこと）
- relatedWords: 合わせて覚えると便利な関連語・類義語（3〜5個）`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              entries: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    word: { type: Type.STRING },
                    readingOrPartOfSpeech: { type: Type.STRING },
                    phonetics: { type: Type.STRING },
                    meaning: { type: Type.STRING },
                    detailedMeanings: { type: Type.ARRAY, items: { type: Type.STRING } },
                    examples: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          sentence: { type: Type.STRING },
                          translation: { type: Type.STRING },
                        },
                        required: ['sentence'],
                      },
                    },
                    citations: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          url: { type: Type.STRING },
                          excerpt: { type: Type.STRING },
                        },
                        required: ['title', 'url', 'excerpt'],
                      },
                    },
                    relatedWords: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['word', 'phonetics', 'meaning', 'examples', 'citations'],
                },
              },
            },
            required: ['entries'],
          },
        },
      });

      const parsed = parseJsonFromText<{ entries?: any[] }>(synthesisRes.text || '');
      const rawEntries = Array.isArray(parsed?.entries) ? parsed.entries : [];

      const entries: WordEntry[] = rawEntries.slice(0, 3).map((e, idx) => {
        const safeCitations = (Array.isArray(e.citations) ? e.citations : [])
          .filter((c: any) => c && typeof c.url === 'string' && isSafeExternalUrl(c.url) && !isGoogleSearchOrRedirectUrl(c.url))
          .map((c: any) => ({
            title: String(c.title || extractDomain(c.url)),
            url: String(c.url),
            domain: extractDomain(c.url),
            excerpt: String(c.excerpt || ''),
          }));

        const finalCitations =
          safeCitations.length > 0
            ? safeCitations
            : allSources.slice(0, 2).map((s) => ({
                title: s.title,
                url: s.url,
                domain: s.domain,
                excerpt: s.excerpt,
              }));

        return {
          id: `word-${Date.now()}-${idx}`,
          word: String(e.word || cleanQuery),
          readingOrPartOfSpeech: String(e.readingOrPartOfSpeech || '用語'),
          phonetics: String(e.phonetics || `/${cleanQuery}/`),
          meaning: String(e.meaning || ''),
          detailedMeanings: Array.isArray(e.detailedMeanings) ? e.detailedMeanings.map(String) : [],
          examples: Array.isArray(e.examples)
            ? e.examples.map((ex: any) => ({
                sentence: String(ex.sentence || ''),
                translation: ex.translation ? String(ex.translation) : undefined,
              }))
            : [],
          citations: finalCitations,
          relatedWords: Array.isArray(e.relatedWords) ? e.relatedWords.map(String) : [],
        };
      });

      if (entries.length === 0) {
        return res.status(502).json({ error: '単語・用語の情報をうまく整理できませんでした。別の言い回しでお試しください。' });
      }

      recordRecentSearch(
        cleanQuery,
        'WORDS 用語辞書',
        entries[0]?.meaning?.slice(0, 80) || '発音記号・意味・例文・引用源を整理',
        'words'
      );

      return res.json({
        query: cleanQuery,
        entries,
      });
    } catch (err: any) {
      console.error('[Words] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Word lookup failed' });
    }
  });

  // 16. AXOVARA [SITES]: High-Volume Google-style Web Results (siteName, title, url, keyword-matched excerpt)
  app.post('/api/sites', async (req: Request, res: Response) => {
    const {
      query = '',
      targetLanguage = 'ja',
      page = 1,
      excludeUrls = [],
    } = req.body as {
      query?: string;
      targetLanguage?: SupportedLanguageCode;
      page?: number;
      excludeUrls?: string[];
    };
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      return res.status(400).json({ error: 'Search keyword is required' });
    }
    const pageNum = Math.max(1, Number(page) || 1);
    const langLabel = getTargetLanguageInstruction(targetLanguage);
    const excludeSet = new Set(
      (Array.isArray(excludeUrls) ? excludeUrls : [])
        .map((u) => String(u || '').trim().toLowerCase().replace(/\/$/, ''))
        .filter(Boolean)
    );

    try {
      const planPromise = hasGeminiKey()
        ? withTimeout(
            generateContentWithFallback({
              primaryModel: 'gemini-3.5-flash-lite',
              contents: `Web検索キーワード「${cleanQuery}」（ページ ${pageNum}）について、検索結果を大幅に増やすための英語検索語と関連角度の検索語をJSONで返してください。
- englishQuery: 英語での簡潔な検索キーワード
- altQuery: 公式情報・解説・比較・データなど少し別の角度の検索キーワード（${langLabel}）`,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    englishQuery: { type: Type.STRING },
                    altQuery: { type: Type.STRING },
                  },
                  required: ['englishQuery', 'altQuery'],
                },
              },
            }),
            3500,
            'Sites query planner'
          ).catch(() => null)
        : Promise.resolve(null);

      const directPromise = fetchDirectWebArticles(cleanQuery, targetLanguage, { page: pageNum });

      const gsPrimaryPromise =
        hasGeminiKey() && isGoogleSearchQuotaAvailable()
          ? withTimeout(
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents:
                  pageNum > 1
                    ? `Search the web using googleSearch for "${cleanQuery}" (deeper results batch #${pageNum}, language preference: ${langLabel}). Find diverse official pages, institutional sites, technical articles, guides, and reference pages not limited to only the top 3 obvious links.`
                    : `Search the web using googleSearch for "${cleanQuery}" (language preference: ${langLabel}). Return a wide variety of relevant real webpages across official websites, documentation, reference encyclopedias, research portals, and informational articles.`,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  tools: [{ googleSearch: {} }],
                },
              }),
              9500,
              'Sites googleSearch primary'
            ).catch((err: any) => {
              markGoogleSearchQuotaError(err);
              return null;
            })
          : Promise.resolve(null);

      const gsSecondaryPromise =
        hasGeminiKey() && isGoogleSearchQuotaAvailable()
          ? withTimeout(
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: `Search the web using googleSearch for "${cleanQuery}" (official resources, statistics, detailed guides, comparisons, or academic papers; prefer ${langLabel} and authoritative global portals).`,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  tools: [{ googleSearch: {} }],
                },
              }),
              9500,
              'Sites googleSearch secondary'
            ).catch((err: any) => {
              markGoogleSearchQuotaError(err);
              return null;
            })
          : Promise.resolve(null);

      const [planRes, directArticles, gsRes1, gsRes2] = await Promise.all([
        planPromise,
        directPromise,
        gsPrimaryPromise,
        gsSecondaryPromise,
      ]);

      const planParsed = planRes?.text
        ? parseJsonFromText<{ englishQuery?: string; altQuery?: string }>(planRes.text)
        : null;
      const englishQuery = String(planParsed?.englishQuery || '').trim();
      const altQuery = String(planParsed?.altQuery || '').trim();

      // Fetch extra Bing RSS + Wikipedia EN for planned queries in parallel
      const extraWebPromise = (async () => {
        const extraTasks: Promise<any[]>[] = [];
        if (englishQuery && englishQuery.toLowerCase() !== cleanQuery.toLowerCase()) {
          extraTasks.push(fetchBingRssItems(englishQuery, (pageNum - 1) * 10 + 1, 'en'));
        }
        if (altQuery && altQuery.toLowerCase() !== cleanQuery.toLowerCase()) {
          extraTasks.push(fetchBingRssItems(altQuery, (pageNum - 1) * 10 + 1, targetLanguage));
        }
        if (extraTasks.length === 0) return [];
        const batches = await Promise.all(extraTasks);
        return batches.flat();
      })();

      // Resolve grounded URLs across both Google Search responses (up to 24 chunks)
      const allChunks: any[] = [];
      const seenChunkUris = new Set<string>();
      for (const gsR of [gsRes1, gsRes2]) {
        const chunks = (gsR?.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
        for (const c of chunks) {
          if (c?.web?.uri && !seenChunkUris.has(c.web.uri)) {
            seenChunkUris.add(c.web.uri);
            allChunks.push(c);
          }
        }
      }

      const [resolvedChunks, extraWebArticles] = await Promise.all([
        Promise.all(
          allChunks.slice(0, 24).map(async (c) => {
            const realUrl = (await resolveRealUrl(c.web.uri)) || c.web.uri;
            if (!isSafeExternalUrl(realUrl) || isGoogleSearchOrRedirectUrl(realUrl)) return null;
            const dom = extractDomain(realUrl);
            return {
              siteName: dom,
              title: String(c.web.title || dom),
              url: realUrl,
              domain: dom,
              snippet: `${c.web.title || cleanQuery} (${dom}) に関するWeb情報・解説ページ。`,
              fromGrounding: true,
            };
          })
        ),
        extraWebPromise,
      ]);

      const candidateMap = new Map<
        string,
        {
          siteName: string;
          title: string;
          url: string;
          domain: string;
          snippet: string;
          sourceType: 'official' | 'paper' | 'community' | 'benchmark';
          fromGrounding?: boolean;
        }
      >();

      const addCandidate = (entry: {
        siteName: string;
        title: string;
        url: string;
        domain: string;
        snippet: string;
        sourceType: 'official' | 'paper' | 'community' | 'benchmark';
        fromGrounding?: boolean;
      }) => {
        const cleanUrl = entry.url.split('#')[0].trim();
        const normKey = cleanUrl.toLowerCase().replace(/\/$/, '');
        if (!cleanUrl || excludeSet.has(normKey)) return;
        if (!candidateMap.has(normKey)) {
          candidateMap.set(normKey, { ...entry, url: cleanUrl });
        }
      };

      for (const r of resolvedChunks) {
        if (r) {
          addCandidate({
            ...r,
            sourceType: 'official',
          });
        }
      }

      for (const art of [...directArticles, ...extraWebArticles]) {
        addCandidate({
          siteName: art.source || art.domain,
          title: art.title,
          url: art.url,
          domain: art.domain,
          snippet: art.snippet,
          sourceType: art.sourceType || 'benchmark',
        });
      }

      let allCandidates = Array.from(candidateMap.values());
      if (allCandidates.length === 0) {
        return res.json({
          query: cleanQuery,
          items: [],
          page: pageNum,
          hasMore: false,
          totalNote: '0',
        });
      }

      // Rank top 16 via Gemini Decisions API (`gemini-decision-1`) safely without ever dropping remaining items
      if (hasGeminiKey() && allCandidates.length > 3) {
        try {
          const decisionScores = await withTimeout(
            scoreSourcesWithDecisionApi(
              cleanQuery,
              allCandidates.slice(0, 16).map((c) => ({
                title: c.title,
                url: c.url,
                domain: c.domain,
                source: c.siteName,
                snippet: c.snippet,
                year: '2026',
                sourceType: c.sourceType,
              })),
              16
            ),
            5500,
            'Sites decision scoring'
          );
          allCandidates.sort((a, b) => {
            const sa = decisionScores.get(a.url)?.authorityScore ?? (a.fromGrounding ? 74 : 62);
            const sb = decisionScores.get(b.url)?.authorityScore ?? (b.fromGrounding ? 74 : 62);
            return sb - sa;
          });
        } catch {
          // Proceed cleanly with retrieval order
        }
      }

      // Interleave candidates so no single domain (e.g., wikipedia/qiita) monopolizes the top wave
      const domainCounts = new Map<string, number>();
      const primaryWave: typeof allCandidates = [];
      const overflowWave: typeof allCandidates = [];
      for (const cand of allCandidates) {
        const count = domainCounts.get(cand.domain) || 0;
        if (count < 2) {
          domainCounts.set(cand.domain, count + 1);
          primaryWave.push(cand);
        } else {
          overflowWave.push(cand);
        }
      }
      const diversifiedCandidates = [...primaryWave, ...overflowWave];
      const rawList = diversifiedCandidates.slice(0, 28);

      // Fetch real page excerpts in parallel for top 16 candidates
      const enriched = await Promise.all(
        rawList.map(async (item, idx) => {
          const pageText = idx < 16 ? await fetchPagePlainText(item.url) : '';
          return {
            ...item,
            bodyExcerpt: pageText ? pageText.slice(0, 550) : item.snippet,
          };
        })
      );

      const fallbackKeywords = cleanQuery
        .split(/[\s,、　]+/)
        .filter((w) => w.length >= 2)
        .slice(0, 5);

      let items: SiteSearchItem[] = enriched.map((e, idx) => ({
        id: `site-${pageNum}-${Date.now()}-${idx}`,
        siteName: e.siteName,
        title: e.title,
        url: e.url,
        domain: e.domain,
        excerpt: e.bodyExcerpt.slice(0, 220),
        matchedKeywords: fallbackKeywords,
      }));

      // Let Gemini pick crisp siteName + keyword-relevant excerpt from actual fetched text
      if (hasGeminiKey()) {
        try {
          const siteCorpus = enriched
            .map(
              (e, i) =>
                `[${i}] DOMAIN: ${e.domain} | TITLE: ${e.title}\nTEXT: ${e.bodyExcerpt.slice(0, 320)}`
            )
            .join('\n---\n');

          const refineRes = await withTimeout(
            generateContentWithFallback({
              primaryModel: 'gemini-3.5-flash-lite',
              contents: `検索キーワード「${cleanQuery}」に対して、以下の全 ${enriched.length} 件のWebサイトそれぞれについて「簡潔でわかりやすいサイト名（siteName）」「タイトル（必要なら ${langLabel} に整形）」「キーワードに適する部分の書抜（excerpt：60〜130字で要点・該当箇所を ${langLabel} で整理）」「matchedKeywords（重要語2〜4個）」をJSON配列 items で全件返してください。index は変更しないでください。\n\n${siteCorpus}`,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    items: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          index: { type: Type.INTEGER },
                          siteName: { type: Type.STRING },
                          title: { type: Type.STRING },
                          excerpt: { type: Type.STRING },
                          matchedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['index', 'siteName', 'title', 'excerpt'],
                      },
                    },
                  },
                  required: ['items'],
                },
              },
            }),
            11000,
            'Sites excerpt extraction'
          );

          const parsed = parseJsonFromText<{ items?: any[] }>(refineRes.text || '');
          if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
            const byIndex = new Map<number, any>(parsed.items.map((x) => [Number(x.index), x]));
            items = enriched.map((orig, idx) => {
              const ref = byIndex.get(idx);
              return {
                id: `site-${pageNum}-${Date.now()}-${idx}`,
                siteName: String(ref?.siteName || orig.siteName),
                title: String(ref?.title || orig.title),
                url: orig.url,
                domain: orig.domain,
                excerpt: String(ref?.excerpt || orig.bodyExcerpt.slice(0, 200)),
                matchedKeywords: Array.isArray(ref?.matchedKeywords) && ref.matchedKeywords.length > 0
                  ? ref.matchedKeywords.map(String)
                  : fallbackKeywords,
              };
            });
          }
        } catch {
          // Keep clean fallback extracted excerpts
        }
      }

      recordRecentSearch(
        cleanQuery,
        'SITES Web検索',
        `${items.length}件のサイト・抜粋を一覧表示`,
        'sites'
      );

      return res.json({
        query: cleanQuery,
        items,
        page: pageNum,
        hasMore: (allCandidates.length > rawList.length || items.length >= 8) && pageNum < 5,
        totalNote: String(items.length),
      });
    } catch (err: any) {
      console.error('[Sites] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Site search failed' });
    }
  });

  // 13. [RESEARCH] Continuous Related Search & Report Addendum (/api/research-append)
  app.post('/api/research-append', async (req: Request, res: Response) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }

    const {
      followUpQuery = '',
      baseQuery = '',
      expertiseLevel = 'intermediate',
      targetLanguage = 'ja',
    } = req.body as {
      followUpQuery?: string;
      baseQuery?: string;
      expertiseLevel?: ExpertiseLevel;
      targetLanguage?: SupportedLanguageCode;
    };

    const cleanFollowUp = String(followUpQuery || '').trim();
    if (!cleanFollowUp) {
      return res.status(400).json({ error: 'Follow-up search query is required.' });
    }

    const combinedQuery = baseQuery.trim()
      ? `${baseQuery.trim()} ${cleanFollowUp}`
      : cleanFollowUp;
    const langInstruction = getTargetLanguageInstruction(targetLanguage);

    try {
      const [searchRes, webImages] = await Promise.all([
        withTimeout(
          generateContentWithFallback({
            primaryModel: 'gemini-4-hydrogen',
            contents: `次の追加調査テーマについて、信頼できる公式資料・学術論文・一次情報を優先して調べ、要点をまとめてください。
元テーマ: "${baseQuery}"
追加調査テーマ: "${cleanFollowUp}"
出力言語: ${langInstruction}`,
            config: {
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
          24000,
          'Research append Google Search'
        ),
        fetchWebImagesForQuery(cleanFollowUp, targetLanguage, 8).catch(() => [] as PictureItem[]),
      ]);

      const groundingChunks =
        searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const rawCandidates: { title: string; url: string; domain: string }[] = [];
      const seenUrls = new Set<string>();

      for (const chunk of groundingChunks) {
        if (chunk.web?.uri && isSafeExternalUrl(chunk.web.uri)) {
          const resolved = await resolveRealUrl(chunk.web.uri);
          if (!resolved || !isSafeExternalUrl(resolved) || isGoogleSearchOrRedirectUrl(resolved)) continue;
          const norm = resolved.toLowerCase();
          if (seenUrls.has(norm)) continue;
          seenUrls.add(norm);
          rawCandidates.push({
            title: String(chunk.web.title || extractDomain(resolved)),
            url: resolved,
            domain: extractDomain(resolved),
          });
        }
        if (rawCandidates.length >= 6) break;
      }

      if (rawCandidates.length < 3) {
        const directFallback = (await fetchDirectWebArticles(combinedQuery, targetLanguage).catch(() => [])).slice(0, 4);
        for (const df of directFallback) {
          if (!isSafeExternalUrl(df.url)) continue;
          const norm = df.url.toLowerCase();
          if (seenUrls.has(norm)) continue;
          seenUrls.add(norm);
          rawCandidates.push({
            title: df.title,
            url: df.url,
            domain: df.domain,
          });
        }
      }

      const topSources = rawCandidates.slice(0, 5);
      const fetchedDetails = await Promise.all(
        topSources.map((src) =>
          withTimeout(
            fetchPageDetailsAndFigures(src.url),
            2400,
            'Append page fetch'
          ).catch(() => ({
            plainText: '',
            pageTitle: '',
            pageDescription: '',
            imageUrls: [] as { imageUrl: string; alt: string; caption?: string }[],
          }))
        )
      );

      const citations: CitationItem[] = topSources.map((src, idx) => {
        const det = fetchedDetails[idx];
        const lowerUrl = src.url.toLowerCase();
        const isPaper =
          lowerUrl.includes('arxiv') ||
          lowerUrl.includes('scholar') ||
          lowerUrl.includes('doi.org') ||
          lowerUrl.includes('nature.com') ||
          lowerUrl.includes('pubmed') ||
          lowerUrl.includes('jstage');
        const isOfficial =
          lowerUrl.includes('.gov') ||
          lowerUrl.includes('.go.jp') ||
          lowerUrl.includes('.edu') ||
          lowerUrl.includes('.ac.jp') ||
          lowerUrl.includes('docs.');
        return {
          id: `cit-append-${Date.now()}-${idx}`,
          title: det.pageTitle || src.title,
          url: src.url,
          domain: src.domain,
          sourceCategory: isPaper ? 'paper' : isOfficial ? 'official' : 'benchmark',
          authorityScore: isOfficial ? 93 : isPaper ? 92 : 84,
          isOfficialOrPaper: isPaper || isOfficial,
          excerpt:
            (det.plainText ? det.plainText.slice(0, 240) : '') ||
            `${src.title} (${src.domain}) の関連記述。`,
          chainStepLabel: cleanFollowUp,
        };
      });

      const appendFigurePool: PictureItem[] = [];
      const seenAppendImg = new Set<string>();
      for (let i = 0; i < topSources.length; i++) {
        const det = fetchedDetails[i];
        const pTitle = det.pageTitle || topSources[i].title;
        const pDesc = det.pageDescription || '';
        for (let j = 0; j < Math.min(2, (det.imageUrls || []).length); j++) {
          const img = det.imageUrls[j];
          const norm = img.imageUrl.trim().toLowerCase();
          if (seenAppendImg.has(norm)) continue;
          seenAppendImg.add(norm);
          appendFigurePool.push({
            id: `fig-append-pool-${i}-${j}`,
            title: img.caption || img.alt || `${cleanFollowUp} (${topSources[i].domain})`,
            imageUrl: img.imageUrl,
            thumbnailUrl: img.imageUrl,
            sourceTitle: pTitle,
            sourceUrl: topSources[i].url,
            domain: topSources[i].domain,
            sourceDescription: pDesc,
            caption: img.caption || img.alt,
          });
        }
      }
      for (const wi of webImages) {
        const norm = wi.imageUrl.trim().toLowerCase();
        if (seenAppendImg.has(norm)) continue;
        seenAppendImg.add(norm);
        appendFigurePool.push(wi);
      }

      const curatedAppendFigs = await filterAndRankImagesWithGemini({
        query: cleanFollowUp,
        targetLanguage,
        images: appendFigurePool,
        maxResults: 2,
        minScore: 55,
      });

      const pageFigures: ReportFigure[] = curatedAppendFigs.map((img, idx) => ({
        id: `fig-append-${Date.now()}-${idx}`,
        imageUrl: img.imageUrl,
        caption: img.title || cleanFollowUp,
        sourceTitle: img.sourceTitle || img.domain,
        sourceUrl: img.sourceUrl || img.imageUrl,
        fallbackDiagramType: idx === 0 ? 'process' : 'architecture',
      }));

      const sourcePromptNotes = citations
        .map((c, idx) => `[${idx + 1}] ${c.title} (${c.url})\n抜粋: ${c.excerpt}`)
        .join('\n\n');

      const sectionGen = await withTimeout(
        generateContentWithFallback({
          primaryModel: 'gemini-4-hydrogen',
          contents: `あなたは丁寧でわかりやすい調査ライターです。以下の追加調査テーマについて、既存レポートにそのまま追記できる新しい1セクションと用語補足をJSONで作成してください。

【ルール】
- 出力言語: ${langInstruction}
- 説明レベル: ${expertiseLevel === 'beginner' ? '専門用語を避けてやさしい日常語で' : expertiseLevel === 'expert' ? '根拠・技術仕様を精密に' : 'わかりやすくバランスよく'}
- 本文(body)や見出し(heading)には「[1]」「[出典]」「https://...」などのインライン引用表記を入れない（引用元タブで別管理するため）

元テーマ: "${baseQuery}"
追加テーマ: "${cleanFollowUp}"
調査メモ:
${(searchRes.text || '').slice(0, 2600)}

参考ソース:
${sourcePromptNotes}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                heading: { type: Type.STRING },
                body: { type: Type.STRING },
                keyTakeaway: { type: Type.STRING },
                glossary: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      term: { type: Type.STRING },
                      explanation: { type: Type.STRING },
                    },
                    required: ['term', 'explanation'],
                  },
                },
              },
              required: ['heading', 'body', 'keyTakeaway'],
            },
          },
        }),
        20000,
        'Research append section generation'
      );

      const parsed = parseJsonFromText<{
        heading?: string;
        body?: string;
        keyTakeaway?: string;
        glossary?: GlossaryTerm[];
      }>(sectionGen.text || '');

      const section: ReportSection = {
        id: `sec-append-${Date.now()}`,
        heading: stripCitationsFromReportText(parsed?.heading || cleanFollowUp),
        body: stripCitationsFromReportText(
          parsed?.body || (searchRes.text || '').slice(0, 1200)
        ),
        keyTakeaway: parsed?.keyTakeaway
          ? stripCitationsFromReportText(parsed.keyTakeaway)
          : undefined,
      };

      const glossary: GlossaryTerm[] = Array.isArray(parsed?.glossary)
        ? parsed.glossary
            .filter((g) => g?.term && g?.explanation)
            .slice(0, 3)
        : [];

      return res.json({
        section,
        citations: sortCitationsByAuthority(citations),
        figures: pageFigures,
        glossary,
      });
    } catch (err: any) {
      console.error('[ResearchAppend] Error:', err?.message);
      return res.status(500).json({ error: err?.message || 'Failed to append research material' });
    }
  });

  // Always return JSON for unmatched /api/* routes (never plain-text/HTML 404)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.path}`,
    });
  });

  // Structured JSON error handler (e.g., multer file limits / malformed JSON)
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = typeof err?.status === 'number' ? err.status : 500;
    res.status(status).json({
      error: err?.message || 'Internal server error',
    });
  });

  return app;
}
