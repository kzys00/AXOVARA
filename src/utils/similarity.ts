export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const va = Number(a[i]) || 0;
    const vb = Number(b[i]) || 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }

  const sim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(-1, Math.min(1, sim));
}

export function similarityToPercent(sim: number): number {
  if (!Number.isFinite(sim)) return 0;
  const clamped = Math.max(0, Math.min(1, sim));
  return Math.round(clamped * 100);
}

export function rankBySemanticSimilarity<T extends { embedding?: number[] }>(
  queryEmbedding: number[],
  items: T[]
): Array<Omit<T, 'embedding'> & { similarityScore: number }> {
  return items
    .map((item) => {
      const { embedding, ...rest } = item;
      const rawSim = embedding ? cosineSimilarity(queryEmbedding, embedding) : 0;
      return {
        ...rest,
        similarityScore: similarityToPercent(rawSim),
      };
    })
    .sort((a, b) => b.similarityScore - a.similarityScore);
}
