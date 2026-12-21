export const FALLBACK_MESSAGE_EN =
  "I couldn't find this in the college documents. Please check with the department or college office.";

export const FALLBACK_MESSAGE_TA =
  'கல்லூரி ஆவணங்களில் இதற்கான தகவல் கிடைக்கவில்லை. தயவுசெய்து துறை அல்லது கல்லூரி அலுவலகத்தை அணுகவும்.';

export interface ScoredChunk {
  score: number;
}

/** Weak retrieval: no chunks at all, or the best similarity score is below the threshold. */
export function isWeakRetrieval(chunks: ScoredChunk[], threshold: number): boolean {
  if (!chunks.length) return true;
  const top = Math.max(...chunks.map((c) => c.score ?? 0));
  return top < threshold;
}

export function containsTamil(text: string): boolean {
  return /[\u0B80-\u0BFF]/.test(text);
}

/** Picks the fallback language from the explicit language filter, else from the question script. */
export function fallbackMessage(question: string, language?: string): string {
  const lang = language?.trim().toUpperCase();
  if (lang === 'TA') return FALLBACK_MESSAGE_TA;
  if (lang === 'EN') return FALLBACK_MESSAGE_EN;
  return containsTamil(question) ? FALLBACK_MESSAGE_TA : FALLBACK_MESSAGE_EN;
}
