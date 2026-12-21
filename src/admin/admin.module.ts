import { Module } from '@nestjs/common';
import { IngestionModule } from '../ingestion/ingestion.module';
import { AdminController } from './admin.controller';

@Module({
  imports: [IngestionModule],
  controllers: [AdminController],
})
export class AdminModule {}
