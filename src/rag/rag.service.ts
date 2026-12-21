import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Document } from 'mongodb';
import { AiService, LlmMessage } from '../ai/ai.service';
import { ChatFilters, Citation } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { fallbackMessage, isWeakRetrieval } from './fallback';
import { buildMetadataFilter } from './filters';
import { SYSTEM_PROMPT, buildContext, ensureOfficeNote } from './prompt';

export interface RetrievedChunk {
  doc_id: string;
  title: string;
  section: string;
  page: number;
  text: string;
  chunk_index: number;
  score: number;
}

export interface RagResult {
  answer: string;
  fallback: boolean;
  citations: Citation[];
  retrieved: Array<{ docId: string; chunkIndex: number; score: number }>;
}

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly ai: AiService,
    private readonly config: ConfigService,
  ) {}

  async retrieve(queryVector: number[], filters?: ChatFilters): Promise<RetrievedChunk[]> {
    const index = this.config.get<string>('rag.vectorIndex') ?? 'campus_chunks_vector_idx';
    const numCandidates = this.config.get<number>('rag.numCandidates') ?? 50;
    const limit = this.config.get<number>('rag.topK') ?? 5;
    const pipeline: Document[] = [
      {
        $vectorSearch: {
          index,
          path: 'embedding',
          queryVector,
          numCandidates,
          limit,
          filter: buildMetadataFilter(filters),
        },
      },
      {
        $project: {
          _id: 0,
          doc_id: 1,
          title: 1,
          section: 1,
          page: 1,
          text: 1,
          chunk_index: 1,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ];
    return this.db.chunkedDocs().aggregate<RetrievedChunk>(pipeline).toArray();
  }

  async answer(params: {
    question: string;
    retrievalQuery: string;
    history: LlmMessage[];
    filters?: ChatFilters;
  }): Promise<RagResult> {
    const { question, retrievalQuery, history, filters } = params;
    const threshold = this.config.get<number>('rag.similarityThreshold') ?? 0.55;

    const queryVector = await this.ai.embedQuery(retrievalQuery);
    const chunks = await this.retrieve(queryVector, filters);
    const retrieved = chunks.map((c) => ({
      docId: c.doc_id,
      chunkIndex: c.chunk_index,
      score: round(c.score),
    }));

    if (isWeakRetrieval(chunks, threshold)) {
      this.logger.log(
        JSON.stringify({ event: 'weak_retrieval', topScore: retrieved[0]?.score ?? null, threshold, retrieved }),
      );
      return { answer: fallbackMessage(question, filters?.language), fallback: true, citations: [], retrieved };
    }

    const context = buildContext(chunks);
    const raw = await this.ai.generateAnswer(SYSTEM_PROMPT, history, context, question);
    const answer = ensureOfficeNote(raw || fallbackMessage(question, filters?.language), question);

    return { answer, fallback: false, citations: toCitations(chunks), retrieved };
  }
}

export function toCitations(chunks: RetrievedChunk[]): Citation[] {
  const seen = new Set<string>();
  const citations: Citation[] = [];
  for (const c of chunks) {
    const key = `${c.doc_id}|${c.section}|${c.page}`;
    if (seen.has(key)) continue;
    seen.add(key);
    citations.push({
      docId: c.doc_id,
      title: c.title,
      section: c.section ?? '',
      page: c.page ?? 1,
      score: round(c.score),
    });
  }
  return citations;
}

function round(n: number): number {
  return Math.round((n ?? 0) * 10000) / 10000;
}
