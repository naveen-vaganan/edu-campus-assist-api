import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IngestionService, UploadFile } from '../ingestion/ingestion.service';
import { UploadDocumentDto } from './dto/upload-document.dto';

const MAX_UPLOAD_BYTES = (Number(process.env.MAX_UPLOAD_MB) || 10) * 1024 * 1024;

@Controller('admin/documents')
export class AdminController {
  constructor(private readonly ingestion: IngestionService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  upload(@UploadedFile() file: UploadFile | undefined, @Body() body: UploadDocumentDto) {
    if (!file) throw new BadRequestException('multipart field "file" is required');
    return this.ingestion.ingest(file, {
      title: body.title,
      docType: body.docType ?? body.doc_type,
      programme: body.programme,
      regulationYear: body.regulationYear ?? body.regulation_year,
      language: body.language,
      supersedesDocId: body.supersedesDocId ?? body.supersedes_doc_id,
    });
  }

  @Get()
  list() {
    return this.ingestion.listDocuments();
  }

  @Patch(':docId/deactivate')
  @HttpCode(200)
  deactivate(@Param('docId') docId: string) {
    return this.ingestion.deactivate(docId);
  }
}
