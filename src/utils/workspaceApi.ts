import type { CanvasItem, ResearchReport } from '../types/search';
import { stripCitationsFromReportText } from './researchHelpers';

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRfc2047Subject(subject: string): string {
  const bytes = new TextEncoder().encode(subject);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export class WorkspaceUnauthorizedError extends Error {
  status: number;
  constructor(message: string, status: number = 401) {
    super(message);
    this.status = status;
  }
}

export function formatResearchTextBundle(report: ResearchReport): {
  title: string;
  keepText: string;
  fullText: string;
  topCitations: { title: string; url: string }[];
} {
  const cleanTitle = stripCitationsFromReportText(report.title || report.query);
  const summary = stripCitationsFromReportText(report.executiveSummary);
  const sectionsText = report.sections
    .map((sec, idx) => {
      const body = stripCitationsFromReportText(sec.body);
      const takeaway = sec.keyTakeaway
        ? `\n要点: ${stripCitationsFromReportText(sec.keyTakeaway)}`
        : '';
      return `【${idx + 1}. ${stripCitationsFromReportText(sec.heading)}】\n${body}${takeaway}`;
    })
    .join('\n\n');

  const topCitations = report.citations.slice(0, 8).map((c) => ({
    title: c.title,
    url: c.url,
  }));
  const citationsBlock =
    topCitations.length > 0
      ? `\n\n--- 引用元 ---\n${topCitations.map((c, i) => `${i + 1}. ${c.title}\n   ${c.url}`).join('\n')}`
      : '';

  const keepTakeaways = report.sections
    .slice(0, 5)
    .map((s) => `・${stripCitationsFromReportText(s.heading)}${s.keyTakeaway ? `: ${stripCitationsFromReportText(s.keyTakeaway)}` : ''}`)
    .join('\n');

  const keepText = `${cleanTitle}\n\n■ 要約\n${summary}\n\n■ 主なポイント\n${keepTakeaways}${
    topCitations.length > 0
      ? `\n\n■ 主な出典\n${topCitations.slice(0, 4).map((c) => `・${c.title} (${c.url})`).join('\n')}`
      : ''
  }`;

  const fullText = `${cleanTitle}\n対象テーマ: ${report.query}\n\n■ エグゼクティブサマリー\n${summary}\n\n${sectionsText}${citationsBlock}`;

  return {
    title: cleanTitle,
    keepText,
    fullText,
    topCitations,
  };
}

export function formatCanvasTextBundle(items: CanvasItem[]): {
  title: string;
  keepText: string;
  fullText: string;
} {
  const title = `Axovara アクション・キャンバスまとめ (${items.length}件)`;
  const blocks = items.map((item, idx) => {
    const points =
      item.keyPoints.length > 0
        ? `\n${item.keyPoints.slice(0, 3).map((p) => `  - ${p}`).join('\n')}`
        : '';
    const link = item.url && item.url !== '#' ? `\n  URL: ${item.url}` : '';
    return `${idx + 1}. ${item.title} [${item.source}]\n  ${stripCitationsFromReportText(item.snippet)}${points}${link}`;
  });
  const body = blocks.join('\n\n');
  return {
    title,
    keepText: `${title}\n\n${body}`.slice(0, 6000),
    fullText: `${title}\n保存日時: ${new Date().toLocaleString('ja-JP')}\n\n${body}`,
  };
}

export async function createGmailDraftOrSend(params: {
  accessToken: string;
  mode: 'draft' | 'send';
  to: string;
  subject: string;
  bodyText: string;
}): Promise<{ id: string; webUrl: string }> {
  const safeTo = params.to.replace(/[\r\n]/g, '').trim();
  const safeSubject = params.subject.replace(/[\r\n]/g, ' ').trim() || 'Axovara Research Note';
  const mimeLines = [
    ...(safeTo ? [`To: ${safeTo}`] : []),
    `Subject: ${encodeRfc2047Subject(safeSubject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.bodyText,
  ];
  const raw = encodeBase64UrlUtf8(mimeLines.join('\r\n'));

  const endpoint =
    params.mode === 'draft'
      ? 'https://gmail.googleapis.com/gmail/v1/users/me/drafts'
      : 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
  const payload = params.mode === 'draft' ? { message: { raw } } : { raw };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (res.status === 401 || res.status === 403) {
    throw new WorkspaceUnauthorizedError(
      'Gmailへのアクセス許可が期限切れか不足しています。再認証してください。',
      res.status
    );
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gmail API エラー (${res.status}): ${errText.slice(0, 160)}`);
  }

  const data = await res.json();
  return {
    id: String(data.id || ''),
    webUrl:
      params.mode === 'draft'
        ? 'https://mail.google.com/mail/u/0/#drafts'
        : 'https://mail.google.com/mail/u/0/#sent',
  };
}

export async function saveReportToGoogleDocs(params: {
  accessToken: string;
  title: string;
  bodyText: string;
}): Promise<{ documentId: string; url: string }> {
  const createRes = await fetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: params.title.slice(0, 180) || 'Axovara Research Report',
    }),
  });

  if (createRes.status === 401 || createRes.status === 403) {
    throw new WorkspaceUnauthorizedError(
      'Google ドキュメントの作成権限が不足しているか期限切れです。再認証してください。',
      createRes.status
    );
  }
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`Google Docs 作成エラー (${createRes.status}): ${errText.slice(0, 160)}`);
  }

  const created = await createRes.json();
  const documentId = String(created.documentId || '');
  if (!documentId) {
    throw new Error('Google Docs documentId was not returned.');
  }

  const insertRes = await fetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            insertText: {
              location: { index: 1 },
              text: params.bodyText.slice(0, 40000),
            },
          },
        ],
      }),
    }
  );

  if (!insertRes.ok) {
    const errText = await insertRes.text().catch(() => '');
    throw new Error(`Google Docs 本文書き込みエラー (${insertRes.status}): ${errText.slice(0, 160)}`);
  }

  return {
    documentId,
    url: `https://docs.google.com/document/d/${encodeURIComponent(documentId)}/edit`,
  };
}

export async function createGoogleTask(params: {
  accessToken: string;
  title: string;
  notes: string;
}): Promise<{ id: string; title: string }> {
  const res = await fetch('https://tasks.googleapis.com/tasks/v1/lists/@default/tasks', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: params.title.slice(0, 200),
      notes: params.notes.slice(0, 4000),
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new WorkspaceUnauthorizedError(
      'Google ToDo リストへのアクセス権限が期限切れです。再認証してください。',
      res.status
    );
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Tasks API エラー (${res.status}): ${errText.slice(0, 160)}`);
  }

  const data = await res.json();
  return {
    id: String(data.id || ''),
    title: String(data.title || params.title),
  };
}
