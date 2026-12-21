import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { ChatRole } from '../common/types';

export interface LlmMessage {
  role: ChatRole;
  content: string;
}

const EMBED_BATCH_SIZE = 32;

/** Removes Qwen3 reasoning blocks so only the final answer reaches the student. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*<\/think>/i, '')
    .trim();
}

/**
 * Cloudflare Workers AI client over its OpenAI-compatible endpoint.
 * The embedding model is pinned by config and used for BOTH ingestion and queries.
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private client: OpenAI | null = null;

  readonly embeddingModel: string;
  readonly embeddingDimensions: number;
  readonly llmModel: string;

  constructor(private readonly config: ConfigService) {
    this.embeddingModel = this.config.get<string>('cloudflare.embeddingModel') ?? '@cf/baai/bge-m3';
    this.embeddingDimensions = this.config.get<number>('cloudflare.embeddingDimensions') ?? 1024;
    this.llmModel = this.config.get<string>('cloudflare.llmModel') ?? '@cf/qwen/qwen3-30b-a3b-fp8';
  }

  isConfigured(): boolean {
    const accountId = this.config.get<string>('cloudflare.accountId');
    const apiToken = this.config.get<string>('cloudflare.apiToken');
    return Boolean(accountId && apiToken);
  }

  private getClient(): OpenAI {
    if (this.client) return this.client;
    const accountId = this.config.get<string>('cloudflare.accountId');
    const apiToken = this.config.get<string>('cloudflare.apiToken');
    if (!accountId || !apiToken) {
      throw new ServiceUnavailableException('Cloudflare Workers AI is not configured. Set CF_ACCOUNT_ID and CF_API_TOKEN.');
    }
    this.client = new OpenAI({
      apiKey: apiToken,
      baseURL: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
      timeout: 60_000,
      maxRetries: 2,
    });
    return this.client;
  }

  /** Embeds texts in batches with the pinned embedding model, preserving input order. */
  async embedTexts(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    const client = this.getClient();
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
      try {
        const res = await client.embeddings.create({ model: this.embeddingModel, input: batch });
        const ordered = [...res.data].sort((a, b) => a.index - b.index).map((d) => d.embedding as number[]);
        if (ordered.length !== batch.length) {
          throw new Error(`Expected ${batch.length} embeddings, got ${ordered.length}`);
        }
        for (const v of ordered) {
          if (v.length !== this.embeddingDimensions) {
            this.logger.warn(
              `Embedding dimension ${v.length} differs from configured ${this.embeddingDimensions}; the Atlas index must match the model.`,
            );
            break;
          }
        }
        vectors.push(...ordered);
      } catch (err) {
        this.logger.error(`Embedding request failed: ${(err as Error).message}`);
        throw new BadGatewayException('Embedding service (Cloudflare Workers AI) failed.');
      }
    }
    return vectors;
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.embedTexts([text]);
    return vector;
  }

  /**
   * Generates a grounded answer.
   * Messages: system prompt -> prior chat turns -> final user message containing the retrieved context + question.
   */
  async generateAnswer(
    systemPrompt: string,
    history: LlmMessage[],
    context: string,
    question: string,
  ): Promise<string> {
    const client = this.getClient();
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
      ...history.map((m) => ({ role: m.role, content: m.content }) as OpenAI.Chat.Completions.ChatCompletionMessageParam),
      {
        role: 'user',
        content: `College document context:\n\n${context}\n\n---\nStudent question: ${question}`,
      },
    ];
    try {
      const res = await client.chat.completions.create({
        model: this.llmModel,
        messages,
        temperature: this.config.get<number>('cloudflare.llmTemperature') ?? 0.2,
        max_tokens: this.config.get<number>('cloudflare.llmMaxTokens') ?? 1024,
      });
      const content = res.choices?.[0]?.message?.content ?? '';
      return stripThinking(content);
    } catch (err) {
      this.logger.error(`LLM request failed: ${(err as Error).message}`);
      throw new BadGatewayException('Answer generation (Cloudflare Workers AI) failed.');
    }
  }
}
