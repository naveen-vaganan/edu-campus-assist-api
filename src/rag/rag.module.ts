import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { RagService } from './rag.service';

@Module({
  imports: [AiModule],
  providers: [RagService],
  exports: [RagService],
})
export class RagModule {}
