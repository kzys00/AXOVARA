import type { CardSourceSection, EvidencePoint } from '../types/search.ts';

export function normalizeForQuoteCheck(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[「」『』"'`.,。、:：;；()（）\[\]]/g, '');
}

export function verifyQuoteInSections(
  exactQuote: string,
  sections: CardSourceSection[]
): { verified: boolean; matchedSectionLabel?: string } {
  const cleanQuote = normalizeForQuoteCheck(exactQuote);
  if (!cleanQuote || cleanQuote.length < 3) {
    return { verified: false };
  }

  for (const sec of sections) {
    const cleanBody = normalizeForQuoteCheck(sec.text);
    if (cleanBody.includes(cleanQuote)) {
      return { verified: true, matchedSectionLabel: sec.label };
    }
  }

  // Try matching substantial substring (first 16 chars) if quote was slightly truncated
  if (cleanQuote.length >= 16) {
    const prefix = cleanQuote.slice(0, 16);
    for (const sec of sections) {
      if (normalizeForQuoteCheck(sec.text).includes(prefix)) {
        return { verified: true, matchedSectionLabel: sec.label };
      }
    }
  }

  return { verified: false };
}

export function verifyEvidencePoints(
  evidencePoints: EvidencePoint[],
  sections: CardSourceSection[]
): EvidencePoint[] {
  return evidencePoints.map((ep) => {
    const check = verifyQuoteInSections(ep.exactQuote, sections);
    return {
      point: ep.point,
      sourceSection: check.matchedSectionLabel || ep.sourceSection || 'カード本文',
      exactQuote: ep.exactQuote,
      verifiedInText: check.verified,
    };
  });
}
