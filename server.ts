import http from 'node:http';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import {
  FunctionDeclaration,
  InteractionStatus,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import {
  ai,
  liveAi,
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
} from './server/gemini.ts';
import { cosineSimilarity, similarityToPercent } from './src/utils/similarity.ts';
import { extractDomain, isGoogleSearchOrRedirectUrl, isSafeExternalUrl } from './src/utils/linkUtils.ts';
import { verifyEvidencePoints } from './src/utils/evidenceParser.ts';
import {
  inferExpertiseFromAnswers,
  sortCitationsByAuthority,
  stripCitationsFromReportText,
} from './src/utils/researchHelpers.ts';
import {
  CardSourceSection,
  CitationItem,
  ClarificationAnswer,
  ExpertiseLevel,
  ReportFigure,
  ResearchReport,
  SupportedLanguageCode,
} from './src/types/search.ts';

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.use(express.json({ limit: '10mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB limit
});

// Cache Google Search tool 429 state briefly so searches don't waste 10-15s retrying a depleted quota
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

// Compute relevance score prioritizing keyword in title and multiple mentions on page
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

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    hasServerKey: hasGeminiKey(),
    timestamp: new Date().toISOString(),
  });
});

// 1. Real-time Web Grounding Search (Gemini 4 Hydrogen + Resolved Direct URLs)
app.post('/api/search', async (req, res) => {
  const { query, targetLanguage = 'ja' } = req.body as {
    query?: string;
    targetLanguage?: SupportedLanguageCode;
  };

  if (!query || typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Search query is required' });
  }
  const cleanQuery = query.trim();
  const langLabel = getTargetLanguageInstruction(targetLanguage);

  // Fetch direct web articles in parallel with Gemini search grounding so we always have abundant real destination URLs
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

      // Resolve any grounding redirect URLs to real destination websites in parallel
      const rawChunks = chunks.filter((c) => c.web?.uri).slice(0, 28);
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

  // If GoogleSearch tool is unavailable or returned no cards, synthesize rich multidimensional cards & overview with gemini-4-hydrogen grounded on the live fetched web articles!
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

  // Combine resolved grounding sources + direct open-web articles for rich real link coverage (25–35+ real URLs)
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
      error: 'Search failed',
      message: geminiErrorMsg || 'Gemini APIキーが未設定、または検索結果を取得できませんでした。',
    });
  }

  // Ensure EVERY card has a verified, direct destination URL (never google.com/search)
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

  // Append unused direct web articles so users get 25-32+ real clickable website links!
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

  // Sort strictly by title match + mention frequency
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
app.post('/api/translate', async (req, res) => {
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

// 3. Evidence-Grounded Knowledge Card Summarization (Strictly from card + fetched body text, citing exact quotes & sections)
app.post('/api/summarize-card', async (req, res) => {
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

  // Build explicit labeled sections from the knowledge card ONLY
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
app.post('/api/chain-discover', async (req, res) => {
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
  const directArticles = await fetchDirectWebArticles(seedCard?.title || seedQuery || seedText.slice(0, 60), targetLanguage);

  try {
    let rawNodes: any[] = [];
    let groundingChunks: any[] = [];

    if (isGoogleSearchQuotaAvailable()) {
      try {
        const response = await ai.models.generateContent({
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
        });
        const parsed = parseJsonFromText<{ nodes?: any[] }>(response.text || '');
        rawNodes = Array.isArray(parsed?.nodes) ? parsed.nodes : [];
        groundingChunks = (response.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
      } catch (groundingErr: any) {
        markGoogleSearchQuotaError(groundingErr);
        console.warn('[ChainDiscover] GoogleSearch grounding unavailable, using live web pool:', groundingErr?.message);
      }
    }

    if (rawNodes.length === 0) {
      const fallbackRes = await generateContentWithFallback({
        primaryModel: 'gemini-4-hydrogen',
        contents: `あなたは「芋づる式（連想・連鎖型）ナレッジ探索エンジン」です。
起点トピック: 「${seedText}」
収集済みのWeb記事候補:
${JSON.stringify(directArticles.slice(0, 14))}

これらを参考に、起点トピックから芋づる式に広がる **6〜8個の連鎖ノード** を ${langLabel} のJSON形式で返してください。
url には上記の実在URL（または確実なWikipedia/公式ドキュメントURL）を使い、google.com/search は使わないこと。
relationType は "deep_dive" | "prerequisite" | "application" | "counterpoint" のいずれかをバランス良く割り当てること。`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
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

    // Resolve grounding URLs & combine with direct articles
    const resolvedChunkUrls = await Promise.all(
      groundingChunks.filter((c) => c.web?.uri).slice(0, 12).map(async (c) => {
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

    // Smart Search & Match: Compute real embeddings via gemini-embedding-2 + cosineSimilarity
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
app.post('/api/documents/analyze', upload.single('file'), async (req, res) => {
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

// 6. Multi-turn Gemini Chatbot (default-key compatible models)
app.post('/api/chat', async (req, res) => {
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

// 7. Autonomous Multi-Step Deep Research via SSE (Default-key compatible pipeline using gemini-4-hydrogen + Google Search)
app.post('/api/deep-research', async (req, res) => {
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

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableFinished) {
      clientClosed = true;
    }
  });

  const sendEvent = (event: string, data: any) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    // Stage 1: Plan sub-questions
    sendEvent('step', {
      id: 'plan',
      status: 'running',
      label: '研究計画の策定とサブクエリ分解',
    });

    const planRes = await generateContentWithFallback({
      primaryModel: 'gemini-4-hydrogen',
      contents: `テーマ「${cleanQuery}」を多角的に調査するための4つの独立した調査視点（例: 技術原理、最新動向・実例、課題・反論、コスト・比較）をJSON配列 subQueries (string[]) として返してください。言語: ${langLabel}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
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

    // Stage 2: Parallel Google Search Grounding across sub-queries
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
              const searchRes = await ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: `「${cleanQuery}」の観点「${sq}」について googleSearch を使い、事実・数値・事例・反対意見を${langLabel}で詳しく要約してください。`,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  tools: [{ googleSearch: {} }],
                },
              });

              if (searchRes.text) {
                findings.push(`### 視点${idx + 1}: ${sq}\n${searchRes.text}`);
              }

              const chunks = (searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
              for (const c of chunks.slice(0, 6)) {
                if (!c.web?.uri) continue;
                const realUrl = (await resolveRealUrl(c.web.uri)) || c.web.uri;
                if (isSafeExternalUrl(realUrl) && !isGoogleSearchOrRedirectUrl(realUrl) && !sourceMap.has(realUrl)) {
                  const sObj = {
                    title: String(c.web.title || extractDomain(realUrl)),
                    url: realUrl,
                    domain: extractDomain(realUrl),
                  };
                  sourceMap.set(realUrl, sObj);
                  sendEvent('source', sObj);
                }
              }
              handledByGrounding = true;
            } catch (err: any) {
              markGoogleSearchQuotaError(err);
            }
          }

          if (!handledByGrounding) {
            // Fallback: fetch direct web articles for this sub-query and analyze with gemini-4-hydrogen
            const webItems = await fetchDirectWebArticles(sq, targetLanguage);
            for (const w of webItems.slice(0, 6)) {
              if (!sourceMap.has(w.url)) {
                const sObj = { title: w.title, url: w.url, domain: w.domain };
                sourceMap.set(w.url, sObj);
                sendEvent('source', sObj);
              }
            }
            const subSummary = await generateContentWithFallback({
              primaryModel: 'gemini-3.5-flash-lite',
              contents: `「${cleanQuery}」の観点「${sq}」について、以下のWeb一次資料を踏まえて事実・数値・事例・課題を${langLabel}で簡潔に整理してください。\n${JSON.stringify(webItems.slice(0, 6))}`,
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
      res.end();
      return;
    }
    if (findings.length === 0 && sourcesList.length === 0) {
      sendEvent('error', {
        message: '指定されたテーマのWeb一次情報を取得できませんでした。キーワードを変えて再試行してください。',
      });
      res.end();
      return;
    }

    sendEvent('step', {
      id: 'search',
      status: 'done',
      label: `Web広域検索完了（${sourcesList.length}件の一次ソースを収集）`,
    });

    // Stage 3: Deep Synthesis Report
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
        ? findings.join('\n\n')
        : `収集済み参照ソース:\n${numberedSources}`;

    const reportRes = await generateContentWithFallback({
      primaryModel: 'gemini-4-hydrogen',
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
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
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
  }
});

// 8. Recent Searches (Lightweight 1-Hour Cache Refresh)
app.get('/api/recent-searches', async (_req, res) => {
  try {
    const data = await getHourlyRecentSearches();
    return res.json(data);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load recent searches' });
  }
});

// 9. Uploaded / Pre-Recorded Audio Transcription (gemini-3.5-transcribe)
app.post('/api/transcribe-audio', upload.single('audio'), async (req, res) => {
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
app.post('/api/clarify', async (req, res) => {
  if (!hasGeminiKey()) {
    return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
  }
  const { query = '', fileSummary = '', targetLanguage = 'ja' } = req.body as {
    query?: string;
    fileSummary?: string;
    targetLanguage?: SupportedLanguageCode;
  };
  const cleanQuery = query.trim();
  if (!cleanQuery && !fileSummary.trim()) {
    return res.status(400).json({ error: 'Query or uploaded file summary is required' });
  }
  const langLabel = getTargetLanguageInstruction(targetLanguage);

  try {
    const prompt = `あなたは調査設計アシスタントAIです。
ユーザーが調べたいテーマとアップロード資料の内容を踏まえ、調査を最適化するための **選択式質問を 4〜7問（最大7問）** 生成してください。

【ユーザーの入力テーマ】: ${cleanQuery || '（添付資料を中心とした調査）'}
${fileSummary ? `【添付資料の要約】: ${fileSummary.slice(0, 1200)}` : ''}
【出力言語】: ${langLabel}

【必須要件】
1. 1問目は必ず「専門知識の有無・求める説明レベル（category: "expertise"）」を聞く質問にすること（選択肢に「初心者・入門」「実務・標準レベル」「専門家・技術詳細」のニュアンスを明記）。
2. 2問目以降は「どの方面・観点を掘り下げるか（direction）」「範囲や地域の重視（scope）」「求める情報の種類（depth）」など、このテーマ特有の具体的な選択肢を用意すること。
3. 質問数は最小4問、最大7問。各質問には3〜4個のわかりやすく短い選択肢（options）を設定すること。`;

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
    const rawQuestions = Array.isArray(parsed?.questions) ? parsed.questions : [];
    const questions = rawQuestions
      .slice(0, 7)
      .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length > 0)
      .map((q, qIdx) => ({
        id: String(q.id || `q${qIdx + 1}`),
        question: String(q.question),
        category: ['expertise', 'direction', 'depth', 'scope'].includes(q.category) ? q.category : 'direction',
        multiSelect: Boolean(q.multiSelect),
        options: q.options
          .filter((o: any) => o && typeof o.label === 'string' && o.label.trim())
          .slice(0, 4)
          .map((o: any, oIdx: number) => ({
            id: String(o.id || `opt_${qIdx + 1}_${oIdx + 1}`),
            label: String(o.label),
            description: o.description ? String(o.description) : undefined,
          })),
      }))
      .filter((q) => q.options.length > 0);
    return res.json({ questions });
  } catch (err: any) {
    console.error('[Clarify] Error:', err?.message);
    return res.status(500).json({ error: err?.message || 'Clarification generation failed' });
  }
});

// 11. Steps 3-5: Guided Chain Research Flow via SSE
// - Uses gemini-decision-1 for intent & authority scoring/sorting
// - Uses Google Maps Grounding when location-relevant
// - Performs chain discovery across official docs & papers
// - Extracts clean excerpts & website figures
// - Builds level-tailored Research Report (WITHOUT inline citations) + separate Citations list
app.post('/api/research-flow', async (req, res) => {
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

  const cleanQuery = query.trim() || (fileName ? `${fileName}の調査` : '');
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

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableFinished) {
      clientClosed = true;
    }
  });

  const sendEvent = (event: string, data: any) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    // Stage 1: Gemini Decision 1 intent classification + expertise resolution
    sendEvent('step', {
      id: 'decision',
      status: 'running',
      label: '質問回答と専門レベル・調査方針を解析中',
    });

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

    sendEvent('step', {
      id: 'decision',
      status: 'done',
      label: '質問回答と専門レベル・調査方針の解析完了',
      detail: `対象レベル: ${expertiseLevel === 'beginner' ? '入門・基礎' : expertiseLevel === 'expert' ? '専門家向け' : '実務・標準'} / 分野: ${decisionIntent.topicDomain}${decisionIntent.needsMapsGrounding ? '（地域・Google Maps情報連携あり）' : ''}`,
    });

    // Stage 2: Chain Web Search (Hop 1 + Hop 2) & Optional Google Maps Grounding
    sendEvent('step', {
      id: 'chain_search',
      status: 'running',
      label: '公式サイト・論文を芋づる式にWeb検索中',
    });

    const angleFocus = (answers || [])
      .slice(1, 3)
      .flatMap((a) => a.selectedLabels)
      .join(' ');
    const expandedQuery = angleFocus ? `${cleanQuery} ${angleFocus}` : cleanQuery;

    // Generate 2 focused follow-up queries to trace official docs & papers like a chain
    const hopQueriesPromise = generateContentWithFallback({
      primaryModel: 'gemini-3.5-flash-lite',
      contents: `テーマ「${cleanQuery}」（着眼点: ${angleFocus || '総合'}）について、公式サイトや学術論文を芋づる式にたどるための検索キーワードを2つ、JSON配列 queries (string[]) で返してください。`,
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
    });

    const [hop1Articles, hopQueriesRes, mapsRes] = await Promise.all([
      fetchDirectWebArticles(cleanQuery, targetLanguage),
      hopQueriesPromise.catch(() => null),
      decisionIntent.needsMapsGrounding
        ? fetchGoogleMapsGrounding(expandedQuery, latLng)
        : Promise.resolve({ summaryText: '', mapPlaces: [] }),
    ]);

    const parsedHopQueries = parseJsonFromText<{ queries?: string[] }>(hopQueriesRes?.text || '');
    const secondaryQuery =
      parsedHopQueries?.queries?.[0] || `${extractCompactKeywords(cleanQuery)} official paper`;
    const tertiaryQuery = parsedHopQueries?.queries?.[1];
    const [hop2Articles, hop3Articles] = await Promise.all([
      fetchDirectWebArticles(secondaryQuery, targetLanguage),
      hop1Articles.length < 4 && tertiaryQuery && tertiaryQuery !== secondaryQuery
        ? fetchDirectWebArticles(tertiaryQuery, targetLanguage)
        : Promise.resolve([]),
    ]);

    // Also include Google Search Grounding links if quota permits
    const groundingSources: { title: string; url: string; domain: string; snippet: string }[] = [];
    if (isGoogleSearchQuotaAvailable()) {
      try {
        const gsRes = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Find authoritative official websites, government documentation, and peer-reviewed papers about "${expandedQuery}".`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        });
        const chunks = (gsRes.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as any[];
        const resolved = await Promise.all(
          chunks.filter((c) => c.web?.uri).slice(0, 10).map(async (c) => {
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
      } catch (err: any) {
        markGoogleSearchQuotaError(err);
      }
    }

    // Deduplicate candidate sources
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
    for (const item of [...hop1Articles, ...hop2Articles, ...hop3Articles]) {
      if (!candidateMap.has(item.url)) {
        candidateMap.set(item.url, item);
      }
    }

    const candidates = Array.from(candidateMap.values());
    if (clientClosed) {
      res.end();
      return;
    }
    sendEvent('step', {
      id: 'chain_search',
      status: 'done',
      label: `芋づる式Web収集完了（${candidates.length}件の候補を発見）`,
    });

    // Stage 3: Score & Sort Sources with gemini-decision-1 + Extract Real Text & Figures
    sendEvent('step', {
      id: 'score_extract',
      status: 'running',
      label: '公式サイト・論文の信頼性評価と本文書抜・図表抽出中',
    });

    const decisionScores = await scoreSourcesWithDecisionApi(cleanQuery, candidates);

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

    const topSources = scoredCandidates.slice(0, 8);
    const pageExtracts = await Promise.all(
      topSources.map(async (src) => {
        const { plainText, imageUrls } = await fetchPageDetailsAndFigures(src.url);
        return {
          src,
          plainText: plainText || src.snippet,
          imageUrls,
        };
      })
    );

    // Collect real web figures cleanly
    const collectedFigures: ReportFigure[] = [];
    for (const entry of pageExtracts) {
      if (collectedFigures.length >= 4) break;
      const fig = entry.imageUrls[0];
      if (fig) {
        collectedFigures.push({
          id: `fig-${collectedFigures.length + 1}`,
          imageUrl: fig.imageUrl,
          caption: fig.alt && fig.alt.length > 4 ? fig.alt : `${entry.src.title} の解説図版`,
          sourceTitle: entry.src.title,
          sourceUrl: entry.src.url,
          fallbackDiagramType: collectedFigures.length % 2 === 0 ? 'architecture' : 'process',
        });
      }
    }

    // Build real corpus for synthesis & chain nodes
    const sourceCorpus = pageExtracts
      .map(
        (p, idx) =>
          `[SOURCE_${idx + 1}]
TITLE: ${p.src.title}
URL: ${p.src.url}
DOMAIN: ${p.src.domain}
CATEGORY: ${p.src.sourceType} (Authority: ${p.src.authorityScore}%)
CONTENT_EXCERPT: ${p.plainText.slice(0, 1400)}`
      )
      .join('\n\n');

    sendEvent('step', {
      id: 'score_extract',
      status: 'done',
      label: '公式サイト・論文の精査と図表・本文書抜完了',
      detail: `上位 ${topSources.length} 件の公式・論文ソースと ${collectedFigures.length} 点の図版を抽出`,
    });

    // Stage 4: Synthesize Level-Tailored Report + Separate Excerpted Citations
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
${fileContext ? `\n【アップロード資料（${fileName}）からの情報】:\n${fileContext.slice(0, 2000)}` : ''}
${mapsRes.summaryText ? `\n【Google Maps地域参照情報】:\n${mapsRes.summaryText.slice(0, 800)}` : ''}
【説明レベル方針】: ${levelInstruction}

【収集された実在公式サイト・論文データ】:
${sourceCorpus}

【絶対遵守ルール】
1. **report（調査結果タブ用）**:
   - title, executiveSummary, sections (3〜5セクション: heading, body, keyTakeaway) は、Webの内容を分かりやすく言い換えたり整理して、非常に読みやすくスッキリした文章にすること。
   - **レポート本文（title, executiveSummary, sections）の中には、引用番号 [1] や「出典:〜」「https://〜」などの引用源表記を一切入れないこと！**
   - glossary: 本文に登場する専門用語のわかりやすい補足解説（3〜6個）。
2. **citations（引用元タブ用）**:
   - 上記で参照した各サイトについて、元の title、url、および **実際に参考にした部分の書抜（excerpt：本文から抜粋・要約した具体的記述 80〜180字）** を配列で返すこと。
3. **figureCaptions**: 抽出済み図版 ${collectedFigures.length} 点について、テーマに沿った分かりやすい図タイトル（日本語/${langLabel}）を提案（${collectedFigures.length}個以内）。`;

    const synthRes = await generateContentWithFallback({
      primaryModel: 'gemini-4-hydrogen',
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

    // Build clean citation-free sections (never return blank sections array)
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

    // Build clean citations list strictly verified against topSources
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

    // Include Maps places into citations if returned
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

    // Update figure captions from Gemini synthesis & guarantee at least 1 architectural visual fallback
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

    // Build initial ChainNode seeds from scored sources with real gemini-embedding-2 semantic similarity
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
        const embedRes = await ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: textsToEmbed.map((t) => ({ parts: [{ text: t }] })),
        });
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
  }
});

// 12. Translate a structured ResearchReport into targetLanguage
app.post('/api/translate-report', async (req, res) => {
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

// 13. Synthesize Unified Summary Report from collected items & saved reports in Action Canvas
app.post('/api/canvas/synthesize-report', async (req, res) => {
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

// Vite / Static Middleware + HTTP + WebSocket Server
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static('dist'));
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
    if (
      pathname === '/ws/live-voice' ||
      pathname === '/ws/live-translate' ||
      pathname === '/ws/live-transcribe'
    ) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      // Allow Vite or other non-matching upgrades to pass/close cleanly if unhandled
    }
  });

  wss.on('connection', async (clientWs: WebSocket, request: http.IncomingMessage) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;
    const targetLang = (reqUrl.searchParams.get('lang') || 'en') as SupportedLanguageCode;

    if (!hasGeminiKey()) {
      clientWs.send(JSON.stringify({ type: 'error', message: 'Gemini API key is not configured on the server.' }));
      clientWs.close();
      return;
    }

    // A. Live Voice Conversation Search (gemini-4-live)
    if (pathname === '/ws/live-voice') {
      let session: any = null;
      let clientClosed = false;
      const pendingInputs: Array<{ audio?: string; text?: string }> = [];

      const dispatchLiveVoiceInput = (activeSession: any, msg: { audio?: string; text?: string }) => {
        if (!activeSession) return;
        if (msg.audio) {
          activeSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text) {
          activeSession.sendRealtimeInput({ text: String(msg.text) });
        }
      };

      clientWs.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg || (!msg.audio && !msg.text)) return;
          if (session) {
            dispatchLiveVoiceInput(session, msg);
          } else if (pendingInputs.length < 64) {
            pendingInputs.push(msg);
          }
        } catch {}
      });

      clientWs.on('close', () => {
        clientClosed = true;
        pendingInputs.length = 0;
        try {
          session?.close();
        } catch {}
      });

      const executeAxovaraSearchTool: FunctionDeclaration = {
        name: 'execute_axovara_search',
        description: 'Triggers a real-time multi-dimensional web search on the Axovara main interface for the user.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            query: {
              type: Type.STRING,
              description: 'Clean search query extracted from the user voice conversation.',
            },
          },
          required: ['query'],
        },
      };

      try {
        session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
            },
            tools: [{ functionDeclarations: [executeAxovaraSearchTool] }],
            systemInstruction: `あなたは知識探索エンジン「Axovara」の音声対話パートナーです。
ユーザーの質問に自然な音声で分かりやすく簡潔に答えつつ、調べたいテーマや検索意図があれば必ず execute_axovara_search ツールを呼び出して画面に検索結果を表示してください。応答言語は ${getTargetLanguageInstruction(targetLang)} を基本とします。`,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;

              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ type: 'input_transcript', text: content.inputTranscription.text }));
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(JSON.stringify({ type: 'output_transcript', text: content.outputTranscription.text }));
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ type: 'interrupted' }));
              }
              if (content?.turnComplete) {
                clientWs.send(JSON.stringify({ type: 'turn_complete' }));
              }
              if (content?.interactionStatus) {
                clientWs.send(
                  JSON.stringify({
                    type: 'status',
                    busy: content.interactionStatus === InteractionStatus.IN_PROGRESS,
                  })
                );
              }
              for (const call of message.toolCall?.functionCalls ?? []) {
                if (call.name === 'execute_axovara_search') {
                  const q = String((call.args as any)?.query || '').trim();
                  if (q) {
                    clientWs.send(JSON.stringify({ type: 'search_command', query: q }));
                  }
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: { status: 'triggered', query: q },
                      },
                    ],
                  });
                }
              }
            },
            onerror: (err: any) => {
              console.error('[LiveVoice] Gemini error:', err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: 'error', message: err?.message || 'Live voice session error' }));
              }
            },
            onclose: (ev: any) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                const code = ev?.code;
                if (code && code !== 1000 && code !== 1001) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'error',
                      message: ev?.reason || `音声セッションが切断されました (code: ${code})`,
                    })
                  );
                } else {
                  clientWs.send(JSON.stringify({ type: 'closed', code }));
                }
                clientWs.close();
              }
            },
          },
        });

        if (clientClosed || clientWs.readyState !== WebSocket.OPEN) {
          try {
            session?.close();
          } catch {}
          return;
        }

        while (pendingInputs.length > 0) {
          const item = pendingInputs.shift()!;
          dispatchLiveVoiceInput(session, item);
        }
        clientWs.send(JSON.stringify({ type: 'ready', mode: 'voice' }));
      } catch (err: any) {
        console.error('[LiveVoice] Connect failed:', err?.message);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'error', message: err?.message || 'Failed to start Live Voice' }));
          clientWs.close();
        }
      }
      return;
    }

    // B. Live Speech-to-Speech Translation (gemini-4-live-translate)
    if (pathname === '/ws/live-translate') {
      let session: any = null;
      let clientClosed = false;
      const pendingAudio: string[] = [];

      clientWs.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg?.audio) return;
          if (session) {
            session.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (pendingAudio.length < 64) {
            pendingAudio.push(msg.audio);
          }
        } catch {}
      });

      clientWs.on('close', () => {
        clientClosed = true;
        pendingAudio.length = 0;
        try {
          session?.close();
        } catch {}
      });

      try {
        session = await liveAi.live.connect({
          model: 'gemini-4-live-translate',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            translationConfig: {
              targetLanguageCode: targetLang,
              echoTargetLanguage: false,
            },
          } as any,
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;

              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ type: 'input_transcript', text: content.inputTranscription.text }));
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(JSON.stringify({ type: 'output_transcript', text: content.outputTranscription.text }));
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ type: 'interrupted' }));
              }
              if (content?.turnComplete) {
                clientWs.send(JSON.stringify({ type: 'turn_complete' }));
              }
            },
            onerror: (err: any) => {
              console.error('[LiveTranslate] Gemini error:', err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: 'error', message: err?.message || 'Live translation error' }));
              }
            },
            onclose: (ev: any) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                const code = ev?.code;
                if (code && code !== 1000 && code !== 1001) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'error',
                      message: ev?.reason || `リアルタイム翻訳が切断されました (code: ${code})`,
                    })
                  );
                } else {
                  clientWs.send(JSON.stringify({ type: 'closed', code }));
                }
                clientWs.close();
              }
            },
          },
        });

        if (clientClosed || clientWs.readyState !== WebSocket.OPEN) {
          try {
            session?.close();
          } catch {}
          return;
        }

        while (pendingAudio.length > 0) {
          const audio = pendingAudio.shift()!;
          session.sendRealtimeInput({
            audio: { data: audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
        clientWs.send(JSON.stringify({ type: 'ready', mode: 'translate', targetLang }));
      } catch (err: any) {
        console.error('[LiveTranslate] Connect failed:', err?.message);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'error', message: err?.message || 'Failed to start Live Translate' }));
          clientWs.close();
        }
      }
      return;
    }

    // C. Live Audio Transcription (gemini-3.5-transcribe-live)
    if (pathname === '/ws/live-transcribe') {
      let session: any = null;
      let clientClosed = false;
      const pendingAudio: string[] = [];

      clientWs.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg?.audio) return;
          if (session) {
            session.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (pendingAudio.length < 64) {
            pendingAudio.push(msg.audio);
          }
        } catch {}
      });

      clientWs.on('close', () => {
        clientClosed = true;
        pendingAudio.length = 0;
        try {
          session?.close();
        } catch {}
      });

      try {
        session = await liveAi.live.connect({
          model: 'gemini-3.5-transcribe-live',
          config: {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: {
              languageCodes: [],
            },
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.interimInputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({
                    type: 'interim_transcript',
                    text: content.interimInputTranscription.text,
                  })
                );
              }
              if (content?.inputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({
                    type: 'transcript',
                    text: content.inputTranscription.text,
                  })
                );
              }
            },
            onerror: (err: any) => {
              console.error('[LiveTranscribe] Gemini error:', err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({ type: 'error', message: err?.message || 'Live transcription error' })
                );
              }
            },
            onclose: (ev: any) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                const code = ev?.code;
                if (code && code !== 1000 && code !== 1001) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'error',
                      message: ev?.reason || `音声文字起こしセッションが切断されました (code: ${code})`,
                    })
                  );
                } else {
                  clientWs.send(JSON.stringify({ type: 'closed', code }));
                }
                clientWs.close();
              }
            },
          },
        });

        if (clientClosed || clientWs.readyState !== WebSocket.OPEN) {
          try {
            session?.close();
          } catch {}
          return;
        }

        while (pendingAudio.length > 0) {
          const audio = pendingAudio.shift()!;
          session.sendRealtimeInput({
            audio: { data: audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
        clientWs.send(JSON.stringify({ type: 'ready', mode: 'transcribe' }));
      } catch (err: any) {
        console.error('[LiveTranscribe] Connect failed:', err?.message);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({ type: 'error', message: err?.message || 'Failed to start Live Transcribe' })
          );
          clientWs.close();
        }
      }
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Axovara] Server started on http://0.0.0.0:${PORT}`);
  });
}

startServer();
