import {
  CanvasItem,
  CardGroundedSummary,
  ChainNode,
  ClarificationAnswer,
  ClarificationQuestion,
  DocumentAnalysisResult,
  RecentSearchEntry,
  ResearchReport,
  SearchResultCard,
  SupportedLanguageCode,
  WebSource,
} from '../types/search';
import { consumeSseStream } from './sseUtils';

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
}> {
  const response = await fetch('/api/recent-searches');
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || '最近の検索履歴の取得に失敗しました。');
  }
  return data;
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
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || '音声の文字起こしに失敗しました。');
  }
  return data;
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
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || '確認質問の生成に失敗しました。');
  }
  return data;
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
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || '統合要約レポートの生成に失敗しました。');
  }
  return data;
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
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'レポート翻訳に失敗しました。');
  }
  return data.report as ResearchReport;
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

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || data.error || '検索の実行に失敗しました。');
  }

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

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || '翻訳に失敗しました。');
  }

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

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'カード要約の生成に失敗しました。');
  }
  return data as CardGroundedSummary;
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

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || '芋づる式探索に失敗しました。');
  }
  return data;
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

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'ドキュメント分析に失敗しました。');
  }
  return data as DocumentAnalysisResult;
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

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'チャット応答の生成に失敗しました。');
  }
  return data;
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
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || data.message || '調査フローの開始に失敗しました。');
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
