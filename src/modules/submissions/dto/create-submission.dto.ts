import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class SourceFileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  path: string;

  @IsString()
  @MaxLength(1_000_000)
  content: string;
}

export class SourceSnapshotDto {
  @IsOptional()
  @IsUUID()
  exerciseLanguageId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SourceFileDto)
  sourceSnapshot: SourceFileDto[];
}

export class CreateSubmissionDto extends SourceSnapshotDto {
  @IsUUID()
  exerciseId: string;
}
