import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { IngestionService } from './ingestion.service';

@Module({
  imports: [AiModule],
  providers: [IngestionService],
  exports: [IngestionService],
})
export class IngestionModule {}
