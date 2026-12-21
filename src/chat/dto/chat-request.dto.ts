import { Transform, Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';

const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

export class ChatFiltersDto {
  @IsOptional()
  @Transform(upper)
  @IsIn(['EN', 'TA'])
  language?: 'EN' | 'TA';

  @IsOptional()
  @IsString()
  @MaxLength(40)
  programme?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  regulationYear?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  docType?: string;
}

export class ChatRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  sessionId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  question: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChatFiltersDto)
  filters?: ChatFiltersDto;
}
