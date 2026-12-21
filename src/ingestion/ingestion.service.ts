import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { AiService } from '../ai/ai.service';
import { ChunkDocument } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { chunkDocument } from './chunker';
import { parseDocument } from './document-parser';

export interface UploadFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface DocumentMetadataInput {
  title?: string;
  docType?: string;
  programme?: string;
  regulationYear?: string;
  language?: string;
  supersedesDocId?: string;
}

export interface IngestResult {
  docId: string;
  title: string;
  chunkCount: number;
  isActive: boolean;
  createdAt: string;
  superseded?: { docId: string; modifiedChunks: number };
}

export interface DocumentSummary {
  docId: string;
  title: string;
  docType: string;
  programme: string;
  regulationYear: string;
  language: string;
  chunkCount: number;
  isActive: boolean;
  createdAt: string;
}

export function normalizeLanguage(value?: string): 'EN' | 'TA' {
  const v = (value ?? 'EN').trim().toUpperCase();
  if (v === 'EN' || v === 'ENGLISH') return 'EN';
  if (v === 'TA' || v === 'TAMIL') return 'TA';
  throw new BadRequestException('language must be EN or TA');
}

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly ai: AiService,
    private readonly config: ConfigService,
  ) {}

  async ingest(file: UploadFile, meta: DocumentMetadataInput): Promise<IngestResult> {
    if (!file?.buffer?.length) throw new BadRequestException('file is required');
    const language = normalizeLanguage(meta.language);
    const title = meta.title?.trim() || file.originalname.replace(/\.[^.]+$/, '');

    const supersedes = meta.supersedesDocId?.trim();
    if (supersedes) {
      const exists = await this.db.chunkedDocs().countDocuments({ doc_id: supersedes }, { limit: 1 });
      if (!exists) throw new NotFoundException(`supersedesDocId "${supersedes}" was not found`);
    }

    const parsed = await parseDocument(file.buffer, file.originalname, file.mimetype);
    const chunks = await chunkDocument(parsed.pages, {
      chunkSize: this.config.get<number>('chunking.chunkSizeChars'),
      chunkOverlap: this.config.get<number>('chunking.overlapChars'),
    });
    if (!chunks.length) throw new BadRequestException('Document produced no chunks');

    const embeddings = await this.ai.embedTexts(chunks.map((c) => c.text));

    const docId = randomUUID();
    const createdAt = new Date();
    const docs: ChunkDocument[] = chunks.map((c, i) => ({
      doc_id: docId,
      title,
      doc_type: (meta.docType?.trim() || 'other').toLowerCase(),
      programme: meta.programme?.trim() || 'ALL',
      regulation_year: (meta.regulationYear?.trim() || 'ALL').toUpperCase(),
      language,
      section: c.section,
      page: c.page,
      chunk_index: c.chunkIndex,
      text: c.text,
      embedding: embeddings[i],
      is_active: true,
      created_at: createdAt,
    }));

    await this.db.chunkedDocs().insertMany(docs);
    this.logger.log(`Indexed "${title}" (${docId}) as ${docs.length} chunks from ${parsed.format}.`);

    const result: IngestResult = {
      docId,
      title,
      chunkCount: docs.length,
      isActive: true,
      createdAt: createdAt.toISOString(),
    };

    if (supersedes) {
      const res = await this.db.chunkedDocs().updateMany(
        { doc_id: supersedes },
        { $set: { is_active: false, deactivated_at: new Date(), superseded_by: docId } },
      );
      result.superseded = { docId: supersedes, modifiedChunks: res.modifiedCount };
      this.logger.log(`Marked ${res.modifiedCount} chunks of superseded doc ${supersedes} inactive.`);
    }
    return result;
  }

  async listDocuments(): Promise<{ documents: DocumentSummary[] }> {
    const rows = await this.db
      .chunkedDocs()
      .aggregate<{
        _id: string;
        title: string;
        doc_type: string;
        programme: string;
        regulation_year: string;
        language: string;
        chunkCount: number;
        activeChunks: number;
        created_at: Date;
      }>([
        {
          $group: {
            _id: '$doc_id',
            title: { $first: '$title' },
            doc_type: { $first: '$doc_type' },
            programme: { $first: '$programme' },
            regulation_year: { $first: '$regulation_year' },
            language: { $first: '$language' },
            chunkCount: { $sum: 1 },
            activeChunks: { $sum: { $cond: ['$is_active', 1, 0] } },
            created_at: { $first: '$created_at' },
          },
        },
        { $sort: { created_at: -1 } },
      ])
      .toArray();

    return {
      documents: rows.map((r) => ({
        docId: r._id,
        title: r.title,
        docType: r.doc_type,
        programme: r.programme,
        regulationYear: r.regulation_year,
        language: r.language,
        chunkCount: r.chunkCount,
        isActive: r.activeChunks > 0,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      })),
    };
  }

  async deactivate(docId: string): Promise<{ docId: string; isActive: false; modifiedChunks: number }> {
    const exists = await this.db.chunkedDocs().countDocuments({ doc_id: docId }, { limit: 1 });
    if (!exists) throw new NotFoundException(`Document "${docId}" was not found`);
    const res = await this.db
      .chunkedDocs()
      .updateMany({ doc_id: docId, is_active: true }, { $set: { is_active: false, deactivated_at: new Date() } });
    return { docId, isActive: false, modifiedChunks: res.modifiedCount };
  }
}
