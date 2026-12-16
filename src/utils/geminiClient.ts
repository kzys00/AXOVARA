import {
  AppMode,
  CanvasItem,
  CardGroundedSummary,
  ChainNode,
  ClarificationAnswer,
  ClarificationQuestion,
  DocumentAnalysisResult,
  ExpertiseLevel,
  GlobalPoolSummary,
  PicturesSearchResult,
  PictureTabGroup,
  RecentSearchEntry,
  ResearchAppendResponse,
  ResearchReport,
  SearchResultCard,
  SitesSearchResult,
  SupportedLanguageCode,
  WebSource,
  WordsSearchResult,
} from '../types/search';
import { consumeSseStream } from './sseUtils';
import { extractApiErrorMessage, parseJsonApiResponse } from './apiResponse';

export interface SearchApiResponse {
  query: string;
  overview: string;
  cards: SearchResultCard[];
  webSources: WebSource[];
  searchQueries: string[];
  provider: 'gemini-google-grounding' | 'live-web-search';
}

export async function fetchRecentSearches(): Promise<{
  items: RecentSearchEntry[];
  updatedAt: string;
  nextRefreshAt: string;
  poolStats?: GlobalPoolSummary;
  personalItems?: RecentSearchEntry[];
}> {
  const response = await fetch('/api/recent-searches', {
    credentials: 'include',
  });
  return parseJsonApiResponse(response, '最近の検索履歴の取得に失敗しました。');
}

export async function recordPersonalCookieSearch(params: {
  query: string;
  category?: string;
  summaryHint?: string;
  mode?: AppMode;
}): Promise<{ personalItems: RecentSearchEntry[]; poolStats: GlobalPoolSummary }> {
  const response = await fetch('/api/recent-searches/personal', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'AxovaraApp',
    },
    body: JSON.stringify(params),
  });
  return parseJsonApiResponse(response, '個人検索履歴の保存に失敗しました。');
}

export async function clearPersonalCookieSearches(query?: string): Promise<{
  personalItems: RecentSearchEntry[];
}> {
  const response = await fetch('/api/recent-searches/personal', {
    method: 'DELETE',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'AxovaraApp',
    },
    body: JSON.stringify(query ? { query } : {}),
  });
  return parseJsonApiResponse(response, '個人検索履歴の削除に失敗しました。');
}

export async function triggerServerRecentRollup(): Promise<{
  items: RecentSearchEntry[];
  updatedAt: string;
  nextRefreshAt: string;
  poolStats: GlobalPoolSummary;
}> {
  const response = await fetch('/api/recent-searches/rollup', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'AxovaraApp',
    },
    body: JSON.stringify({}),
  });
  return parseJsonApiResponse(response, 'ランキングの集計更新に失敗しました。');
}

export async function transcribeAudioFile(
  file: File,
  targetLanguage: SupportedLanguageCode = 'ja'
): Promise<{ fileName: string; transcript: string }> {
  const form = new FormData();
  form.append('audio', file);
  form.append('targetLanguage', targetLanguage);

  const response = await fetch('/api/transcribe-audio', {
    method: 'POST',
    body: form,
  });
  return parseJsonApiResponse(response, '音声の文字起こしに失敗しました。');
}

export async function generateClarificationQuestions(
  params: {
    query: string;
    fileSummary?: string;
    targetLanguage: SupportedLanguageCode;
  },
  signal?: AbortSignal
): Promise<{ questions: ClarificationQuestion[] }> {
  const response = await fetch('/api/clarify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal,
  });
  return parseJsonApiResponse(response, '確認質問の生成に失敗しました。');
}

export async function synthesizeCanvasReport(
  items: CanvasItem[],
  targetLanguage: SupportedLanguageCode = 'ja'
): Promise<{ title: string; reportMarkdown: string }> {
  const response = await fetch('/api/canvas/synthesize-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, targetLanguage }),
  });
  return parseJsonApiResponse(response, '統合要約レポートの生成に失敗しました。');
}

export async function translateResearchReport(
  targetLanguage: SupportedLanguageCode,
  report: ResearchReport
): Promise<ResearchReport> {
  const response = await fetch('/api/translate-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetLanguage, report }),
  });
  const data = await parseJsonApiResponse<{ report: ResearchReport }>(
    response,
    'レポート翻訳に失敗しました。'
  );
  return data.report;
}

export async function executeGeminiSearch(
  query: string,
  targetLanguage: SupportedLanguageCode = 'ja'
): Promise<SearchApiResponse> {
  const response = await fetch('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, targetLanguage }),
  });

  const data = await parseJsonApiResponse<any>(response, '検索の実行に失敗しました。');

  return {
    query: data.query || query,
    overview: data.overview || '',
    cards: data.cards || [],
    webSources: data.webSources || [],
    searchQueries: data.searchQueries || [],
    provider: data.provider || 'gemini-google-grounding',
  };
}

export async function translateSearchResults(
  targetLanguage: SupportedLanguageCode,
  overview: string,
  cards: SearchResultCard[]
): Promise<{ overview: string; cards: SearchResultCard[] }> {
  const response = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetLanguage, overview, cards }),
  });

  const data = await parseJsonApiResponse<any>(response, '翻訳に失敗しました。');

  const translatedMap = new Map<string, any>(
    (data.cards || []).map((c: any) => [c.id, c])
  );

  const mergedCards = cards.map((orig) => {
    const tr = translatedMap.get(orig.id);
    if (!tr) return orig;
    return {
      ...orig,
      title: tr.title || orig.title,
      snippet: tr.snippet || orig.snippet,
      keyPoints: Array.isArray(tr.keyPoints) && tr.keyPoints.length > 0 ? tr.keyPoints : orig.keyPoints,
      tags: Array.isArray(tr.tags) && tr.tags.length > 0 ? tr.tags : orig.tags,
      serendipityInsight: tr.serendipityInsight || orig.serendipityInsight,
    };
  });

  return {
    overview: data.overview || overview,
    cards: mergedCards,
  };
}

export async function summarizeCardGrounded(
  card: SearchResultCard,
  targetLanguage: SupportedLanguageCode = 'ja',
  fetchPageBody: boolean = true
): Promise<CardGroundedSummary> {
  const response = await fetch('/api/summarize-card', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ card, targetLanguage, fetchPageBody }),
  });

  return parseJsonApiResponse<CardGroundedSummary>(response, 'カード要約の生成に失敗しました。');
}

export async function discoverChainNodes(
  params: {
    seedQuery?: string;
    seedCard?: SearchResultCard;
    parentId?: string | null;
    depth?: number;
    existingCards?: SearchResultCard[];
    targetLanguage?: SupportedLanguageCode;
  },
  signal?: AbortSignal
): Promise<{
  seedText: string;
  nodes: ChainNode[];
  matchedExistingCards: { id: string; title: string; url: string; similarityScore: number }[];
}> {
  const response = await fetch('/api/chain-discover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal,
  });

  return parseJsonApiResponse(response, '芋づる式探索に失敗しました。');
}

export async function analyzeUploadedDocument(
  file: File,
  question: string,
  targetLanguage: SupportedLanguageCode = 'ja'
): Promise<DocumentAnalysisResult> {
  const form = new FormData();
  form.append('file', file);
  form.append('question', question);
  form.append('targetLanguage', targetLanguage);

  const response = await fetch('/api/documents/analyze', {
    method: 'POST',
    body: form,
  });

  return parseJsonApiResponse<DocumentAnalysisResult>(response, 'ドキュメント分析に失敗しました。');
}

export async function sendChatTurn(params: {
  messages: { role: 'user' | 'model'; text: string }[];
  rolePreset: string;
  modelMode: 'balanced' | 'deep' | 'fast';
  targetLanguage: SupportedLanguageCode;
  searchContext?: string;
}): Promise<{ reply: string; modelUsed: string }> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  return parseJsonApiResponse(response, 'チャット応答の生成に失敗しました。');
}

export type ResearchFlowStreamEvent =
  | { type: 'step'; id: string; status: 'running' | 'done'; label: string; detail?: string }
  | { type: 'decision'; needsMaps: boolean; topicDomain: string; expertiseLevel: string }
  | { type: 'report'; report: ResearchReport }
  | { type: 'error'; message: string };

export async function runGuidedResearchStream(
  params: {
    query: string;
    answers: ClarificationAnswer[];
    fileContext?: string;
    fileName?: string;
    targetLanguage: SupportedLanguageCode;
    latLng?: { latitude: number; longitude: number } | null;
  },
  onEvent: (ev: ResearchFlowStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch('/api/research-flow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal,
  });

  if (!response.ok || !response.body) {
    const errMsg = await extractApiErrorMessage(response, '調査フローの開始に失敗しました。');
    throw new Error(errMsg);
  }

  let receivedTerminalEvent = false;

  await consumeSseStream(response.body, ({ event, data }) => {
    if (signal?.aborted) return;
    if (event === 'step') {
      onEvent({ type: 'step', ...data });
    } else if (event === 'decision') {
      onEvent({ type: 'decision', ...data });
    } else if (event === 'report') {
      receivedTerminalEvent = true;
      onEvent({ type: 'report', report: data.report });
    } else if (event === 'error') {
      receivedTerminalEvent = true;
      onEvent({ type: 'error', message: data.message || '調査中にエラーが発生しました。' });
    }
  });

  if (!signal?.aborted && !receivedTerminalEvent) {
    throw new Error('調査ストリームが途中で終了しました。通信状態を確認して再試行してください。');
  }
}

export async function searchPictures(
  query: string,
  targetLanguage: SupportedLanguageCode = 'ja',
  signal?: AbortSignal
): Promise<PicturesSearchResult> {
  const response = await fetch('/api/pictures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, targetLanguage }),
    signal,
  });
  return parseJsonApiResponse<PicturesSearchResult>(response, '画像検索に失敗しました。');
}

export async function fetchPictureTab(
  baseQuery: string,
  addedKeyword: string,
  targetLanguage: SupportedLanguageCode = 'ja',
  options?: { page?: number; excludeUrls?: string[] }
): Promise<PictureTabGroup> {
  const response = await fetch('/api/pictures/tab', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseQuery,
      addedKeyword,
      targetLanguage,
      page: options?.page ?? 1,
      excludeUrls: options?.excludeUrls ?? [],
    }),
  });
  const data = await parseJsonApiResponse<{ tab: PictureTabGroup }>(
    response,
    '追加キーワードタブの取得に失敗しました。'
  );
  return data.tab;
}

export async function lookupWords(
  query: string,
  targetLanguage: SupportedLanguageCode = 'ja',
  signal?: AbortSignal
): Promise<WordsSearchResult> {
  const response = await fetch('/api/words', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, targetLanguage }),
    signal,
  });
  return parseJsonApiResponse<WordsSearchResult>(response, '単語・用語の検索に失敗しました。');
}

export async function searchSites(
  query: string,
  targetLanguage: SupportedLanguageCode = 'ja',
  signal?: AbortSignal,
  options?: { page?: number; excludeUrls?: string[] }
): Promise<SitesSearchResult> {
  const response = await fetch('/api/sites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      targetLanguage,
      page: options?.page ?? 1,
      excludeUrls: options?.excludeUrls ?? [],
    }),
    signal,
  });
  return parseJsonApiResponse<SitesSearchResult>(response, 'サイト検索に失敗しました。');
}

export async function appendResearchToReport(payload: {
  followUpQuery: string;
  baseQuery: string;
  expertiseLevel: ExpertiseLevel;
  targetLanguage: SupportedLanguageCode;
}): Promise<ResearchAppendResponse> {
  const response = await fetch('/api/research-append', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonApiResponse<ResearchAppendResponse>(
    response,
    '追加調査とレポート追記に失敗しました。'
  );
}
