/**
 * Safely parses JSON or extracts clean user-friendly error messages from fetch Responses.
 * Prevents `SyntaxError: Unexpected token ... is not valid JSON` when a host or proxy
 * returns HTML or plain-text 404/502/504 responses (e.g., "The page could not be found").
 */
export async function extractApiErrorMessage(
  response: Response,
  fallbackMessage: string
): Promise<string> {
  let rawText = '';
  try {
    rawText = await response.text();
  } catch {
    return `${fallbackMessage} (HTTP ${response.status})`;
  }

  const trimmed = rawText.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        const msg = parsed.error || parsed.message;
        if (typeof msg === 'string' && msg.trim()) {
          return msg.trim();
        }
      }
    } catch {
      // Non-JSON error body handled below
    }
  }

  if (
    response.status === 404 ||
    /the page could not be found/i.test(trimmed) ||
    /cannot (get|post) \/api/i.test(trimmed)
  ) {
    return 'APIサーバー (/api) に接続できませんでした (404)。バックエンドまたは環境変数 (GEMINI_API_KEY) の設定をご確認ください。';
  }

  if (response.status === 502 || response.status === 504) {
    return `調査サーバーが一時的に混雑またはタイムアウトしました (HTTP ${response.status})。質問をスキップして再試行するか、少し待ってからやり直してください。`;
  }

  if (response.status === 503) {
    return 'サーバー側でGemini APIキーが未設定、または一時利用不可です。Secrets / 環境変数設定をご確認ください。';
  }

  if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    return `${fallbackMessage} (HTTP ${response.status}: HTML応答が返されました)`;
  }

  if (trimmed) {
    return `${fallbackMessage} (HTTP ${response.status}: ${trimmed.slice(0, 100)})`;
  }

  return `${fallbackMessage} (HTTP ${response.status})`;
}

export async function parseJsonApiResponse<T>(
  response: Response,
  fallbackMessage: string
): Promise<T> {
  if (!response.ok) {
    const errMsg = await extractApiErrorMessage(response, fallbackMessage);
    throw new Error(errMsg);
  }

  const rawText = await response.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(`${fallbackMessage} (空の応答が返されました)`);
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    if (
      /the page could not be found/i.test(trimmed) ||
      trimmed.startsWith('<!DOCTYPE') ||
      trimmed.startsWith('<html')
    ) {
      throw new Error(
        'APIエンドポイントではなくWebページ(HTML/404)が返されました。サーバー構成とルーティングをご確認ください。'
      );
    }
    throw new Error(`${fallbackMessage} (JSON以外の応答: ${trimmed.slice(0, 80)})`);
  }
}
