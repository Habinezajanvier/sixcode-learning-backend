import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateExerciseFileDto {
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
}

export class UpdateExerciseFileDto extends PartialType(CreateExerciseFileDto) {}
