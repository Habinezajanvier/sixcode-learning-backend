import { IsEnum, IsOptional, IsUUID } from 'class-validator';

import {
  Difficulty,
  ExerciseType,
  ExerciseVisibility,
  PublicationStatus,
} from '@/common/constants.common';
import { SearchDto } from '@/common/pagination.dto';

export class GetExercisesDto extends SearchDto {
  @IsOptional()
  @IsUUID()
  moduleId?: string;

  @IsOptional()
  @IsUUID()
  lessonId?: string;

  @IsOptional()
  @IsEnum(PublicationStatus)
  status?: PublicationStatus;

  @IsOptional()
  @IsEnum(Difficulty)
  difficulty?: Difficulty;

  @IsOptional()
  @IsEnum(ExerciseType)
  exerciseType?: ExerciseType;

  @IsOptional()
  @IsEnum(ExerciseVisibility)
  visibility?: ExerciseVisibility;
}
