import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreateExerciseFileDto {
  @IsOptional()
  @IsUUID()
  exerciseLanguageId?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  filePath: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  language?: string;

  @IsOptional()
  @IsBoolean()
  isEntryPoint?: boolean;

  @IsOptional()
  @IsBoolean()
  isReadOnly?: boolean;

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;
}

export class UpdateExerciseFileDto extends PartialType(CreateExerciseFileDto) {}
