import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Collection, Db, MongoClient } from 'mongodb';
import { ChatMemoryDocument, ChunkDocument } from '../common/types';

export const CHUNKED_DOCS = 'chunked_docs';
export const CHAT_MEMORY = 'chat_memory';

/**
 * Owns the MongoDB connection and exposes the two v1 collections.
 * Startup is graceful: if MONGODB_URI is missing or the cluster is unreachable,
 * the app still boots (health reports database: "disconnected") and DB-backed
 * endpoints answer 503 until the database is reachable.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private client: MongoClient | null = null;
  private db: Db | null = null;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const uri = this.config.get<string>('mongo.uri') ?? '';
    const dbName = this.config.get<string>('mongo.dbName') ?? 'campus_assist';
    if (!uri) {
      this.logger.warn('MONGODB_URI is not set — starting without a database connection.');
      return;
    }
    try {
      this.client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
      await this.client.connect();
      this.db = this.client.db(dbName);
      await this.db.command({ ping: 1 });
      await this.ensureIndexes();
      this.logger.log(`Connected to MongoDB database "${dbName}".`);
    } catch (err) {
      this.logger.error(`MongoDB connection failed: ${(err as Error).message}. DB-backed endpoints will return 503.`);
      await this.client?.close().catch(() => undefined);
      this.client = null;
      this.db = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.close().catch(() => undefined);
  }

  isConnected(): boolean {
    return this.db !== null;
  }

  getDb(): Db {
    if (!this.db) {
      throw new ServiceUnavailableException('Database is not connected. Check MONGODB_URI.');
    }
    return this.db;
  }

  chunkedDocs(): Collection<ChunkDocument> {
    return this.getDb().collection<ChunkDocument>(CHUNKED_DOCS);
  }

  chatMemory(): Collection<ChatMemoryDocument> {
    return this.getDb().collection<ChatMemoryDocument>(CHAT_MEMORY);
  }

  private async ensureIndexes(): Promise<void> {
    if (!this.db) return;
    try {
      await this.db.collection(CHUNKED_DOCS).createIndexes([
        { key: { doc_id: 1 } },
        { key: { is_active: 1, language: 1, programme: 1, regulation_year: 1, doc_type: 1 } },
      ]);
      await this.db.collection(CHAT_MEMORY).createIndex({ session_id: 1 }, { unique: true });
    } catch (err) {
      this.logger.warn(`Could not ensure indexes: ${(err as Error).message}`);
    }
  }
}
