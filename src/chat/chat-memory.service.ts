import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatTurn } from '../common/types';
import { DatabaseService } from '../database/database.service';

/** Keeps only the last `max` messages. */
export function trimTurns<T>(turns: T[], max: number): T[] {
  if (max <= 0) return [];
  return turns.length > max ? turns.slice(turns.length - max) : turns;
}

@Injectable()
export class ChatMemoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  private get maxTurns(): number {
    return this.config.get<number>('rag.chatMemoryMaxTurns') ?? 6;
  }

  async getTurns(sessionId: string): Promise<ChatTurn[]> {
    const doc = await this.db.chatMemory().findOne({ session_id: sessionId });
    return doc?.turns ?? [];
  }

  /** Appends turns and trims the session to the last CHAT_MEMORY_MAX_TURNS messages. */
  async appendTurns(sessionId: string, newTurns: ChatTurn[]): Promise<void> {
    await this.db.chatMemory().updateOne(
      { session_id: sessionId },
      {
        $push: { turns: { $each: newTurns, $slice: -this.maxTurns } },
        $set: { updated_at: new Date() },
        $setOnInsert: { session_id: sessionId },
      },
      { upsert: true },
    );
  }

  async clear(sessionId: string): Promise<boolean> {
    const res = await this.db.chatMemory().deleteOne({ session_id: sessionId });
    return res.deletedCount > 0;
  }
}
