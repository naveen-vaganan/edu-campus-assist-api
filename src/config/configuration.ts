export interface AppConfig {
  port: number;
  corsOrigins: string[];
  mongo: { uri: string; dbName: string };
  cloudflare: {
    accountId: string;
    apiToken: string;
    embeddingModel: string;
    embeddingDimensions: number;
    llmModel: string;
    llmMaxTokens: number;
    llmTemperature: number;
  };
  rag: {
    similarityThreshold: number;
    topK: number;
    numCandidates: number;
    vectorIndex: string;
    chatMemoryMaxTurns: number;
  };
  chunking: { chunkSizeChars: number; overlapChars: number };
  upload: { maxBytes: number };
}

const num = (value: string | undefined, fallback: number): number => {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export default (): AppConfig => ({
  port: num(process.env.PORT, 8080),
  corsOrigins: (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  mongo: {
    uri: (process.env.MONGODB_URI ?? '').trim(),
    dbName: process.env.MONGODB_DB_NAME?.trim() || 'campus_assist',
  },
  cloudflare: {
    accountId: (process.env.CF_ACCOUNT_ID ?? '').trim(),
    apiToken: (process.env.CF_API_TOKEN ?? '').trim(),
    embeddingModel: process.env.CF_EMBEDDING_MODEL?.trim() || '@cf/baai/bge-m3',
    embeddingDimensions: num(process.env.CF_EMBEDDING_DIMENSIONS, 1024),
    llmModel: process.env.CF_LLM_MODEL?.trim() || '@cf/qwen/qwen3-30b-a3b-fp8',
    llmMaxTokens: num(process.env.CF_LLM_MAX_TOKENS, 1024),
    llmTemperature: num(process.env.CF_LLM_TEMPERATURE, 0.2),
  },
  rag: {
    similarityThreshold: num(process.env.RAG_SIMILARITY_THRESHOLD, 0.55),
    topK: num(process.env.RAG_TOP_K, 5),
    numCandidates: num(process.env.RAG_NUM_CANDIDATES, 50),
    vectorIndex: process.env.RAG_VECTOR_INDEX?.trim() || 'campus_chunks_vector_idx',
    chatMemoryMaxTurns: num(process.env.CHAT_MEMORY_MAX_TURNS, 6),
  },
  chunking: {
    chunkSizeChars: num(process.env.CHUNK_SIZE_CHARS, 2000),
    overlapChars: num(process.env.CHUNK_OVERLAP_CHARS, 300),
  },
  upload: { maxBytes: num(process.env.MAX_UPLOAD_MB, 10) * 1024 * 1024 },
});
