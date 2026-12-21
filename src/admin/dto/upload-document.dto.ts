import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class UploadDocumentDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @Transform(lower)
  @IsString()
  @MaxLength(40)
  docType?: string;

  @IsOptional()
  @Transform(lower)
  @IsString()
  @MaxLength(40)
  doc_type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  programme?: string;

  @IsOptional()
  @Transform(upper)
  @IsString()
  @MaxLength(20)
  regulationYear?: string;

  @IsOptional()
  @Transform(upper)
  @IsString()
  @MaxLength(20)
  regulation_year?: string;

  @IsOptional()
  @Transform(upper)
  @IsIn(['EN', 'TA', 'ENGLISH', 'TAMIL'])
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  supersedesDocId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  supersedes_doc_id?: string;
}
