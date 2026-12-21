import { Module } from '@nestjs/common';
import { RagModule } from '../rag/rag.module';
import { ChatController } from './chat.controller';
import { ChatMemoryService } from './chat-memory.service';
import { ChatService } from './chat.service';

@Module({
  imports: [RagModule],
  controllers: [ChatController],
  providers: [ChatService, ChatMemoryService],
})
export class ChatModule {}
