import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import {
  Difficulty,
  ExerciseType,
  ExerciseVisibility,
  PublicationStatus,
} from '@/common/constants.common';
import { AssessmentOverridesDto } from '../../assessment-profiles/dto/assessment-overrides.dto';

export class ExerciseSampleDto {
  @IsString()
  @MaxLength(10_000)
  input: string;

  @IsString()
  @MaxLength(10_000)
  output: string;

  @IsOptional()
  @IsString()
  @MaxLength(5_000)
  explanation?: string;
}

export class CreateExerciseDto {
  @IsUUID()
  moduleId: string;

  @IsOptional()
  @IsUUID()
  lessonId?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  instructions?: string;

  @IsOptional()
  @IsString()
  inputDescription?: string | null;

  @IsOptional()
  @IsString()
  outputDescription?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ExerciseSampleDto)
  samples?: ExerciseSampleDto[];

  @IsEnum(Difficulty)
  difficulty: Difficulty;

  @IsOptional()
  @IsEnum(ExerciseType)
  exerciseType?: ExerciseType;

  @IsOptional()
  @IsUUID()
  assessmentProfileId?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => AssessmentOverridesDto)
  assessmentOverrides?: AssessmentOverridesDto;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  maxScore?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  timeLimit?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  memoryLimit?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @IsOptional()
  @IsEnum(PublicationStatus)
  status?: PublicationStatus;

  @IsOptional()
  @IsEnum(ExerciseVisibility)
  visibility?: ExerciseVisibility;
}
