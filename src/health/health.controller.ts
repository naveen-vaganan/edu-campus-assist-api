import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  health(): { status: 'ok'; timestamp: string; database: 'connected' | 'disconnected' } {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      database: this.database.isConnected() ? 'connected' : 'disconnected',
    };
  }
}
