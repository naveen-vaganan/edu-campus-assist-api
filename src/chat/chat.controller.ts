import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ChatService } from './chat.service';
import { ChatRequestDto } from './dto/chat-request.dto';

@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post()
  @HttpCode(200)
  ask(@Body() dto: ChatRequestDto) {
    return this.chat.chat(dto);
  }

  @Get(':sessionId')
  history(@Param('sessionId') sessionId: string) {
    return this.chat.history(sessionId);
  }

  @Delete(':sessionId')
  clear(@Param('sessionId') sessionId: string) {
    return this.chat.clear(sessionId);
  }
}
