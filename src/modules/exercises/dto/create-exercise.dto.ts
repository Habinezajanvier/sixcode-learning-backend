import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

import {
  Difficulty,
  ExerciseType,
  PublicationStatus,
} from '@/common/constants.common';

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

  @IsEnum(Difficulty)
  difficulty: Difficulty;

  @IsOptional()
  @IsEnum(ExerciseType)
  exerciseType?: ExerciseType;

  @IsOptional()
  @IsUUID()
  executionProfileId?: string | null;

  @IsOptional()
  @IsUUID()
  assessmentProfileId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @IsOptional()
  @IsEnum(PublicationStatus)
  status?: PublicationStatus;
}
