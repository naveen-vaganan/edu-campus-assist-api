import { Injectable, Logger } from '@nestjs/common';
import { LlmMessage } from '../ai/ai.service';
import { ChatTurn, Citation } from '../common/types';
import { buildRetrievalQuery } from '../rag/prompt';
import { RagService } from '../rag/rag.service';
import { ChatMemoryService } from './chat-memory.service';
import { ChatRequestDto } from './dto/chat-request.dto';

export interface ChatResponse {
  sessionId: string;
  answer: string;
  fallback: boolean;
  citations: Citation[];
  latencyMs: number;
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly memory: ChatMemoryService,
    private readonly rag: RagService,
  ) {}

  async chat(dto: ChatRequestDto): Promise<ChatResponse> {
    const started = Date.now();
    const sessionId = dto.sessionId.trim();
    const question = dto.question.trim();

    const previous = await this.memory.getTurns(sessionId);
    const history: LlmMessage[] = previous.map((t) => ({ role: t.role, content: t.content }));
    const previousUserQuestions = previous.filter((t) => t.role === 'user').map((t) => t.content);
    const retrievalQuery = buildRetrievalQuery(question, previousUserQuestions);

    const result = await this.rag.answer({ question, retrievalQuery, history, filters: dto.filters });

    const now = new Date();
    const turns: ChatTurn[] = [
      { role: 'user', content: question, timestamp: now },
      { role: 'assistant', content: result.answer, citations: result.citations, fallback: result.fallback, timestamp: now },
    ];
    await this.memory.appendTurns(sessionId, turns);

    const latencyMs = Date.now() - started;
    this.logger.log(
      JSON.stringify({
        event: 'chat',
        sessionId,
        fallback: result.fallback,
        filters: dto.filters ?? {},
        retrieved: result.retrieved,
        latencyMs,
      }),
    );
    return { sessionId, answer: result.answer, fallback: result.fallback, citations: result.citations, latencyMs };
  }

  async history(sessionId: string): Promise<{ sessionId: string; turns: ChatTurn[] }> {
    return { sessionId, turns: await this.memory.getTurns(sessionId) };
  }

  async clear(sessionId: string): Promise<{ sessionId: string; deleted: boolean }> {
    return { sessionId, deleted: await this.memory.clear(sessionId) };
  }
}
