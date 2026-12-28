import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

import {
  Difficulty,
  ExerciseType,
  ExerciseVisibility,
  PublicationStatus,
} from '@/common/constants.common';
import { SearchDto } from '@/common/pagination.dto';

export enum ExerciseProgressFilter {
  PASSED = 'passed',
  ATTEMPTED = 'attempted',
  NOT_STARTED = 'not_started',
}

export enum ExerciseSort {
  CURRICULUM = 'curriculum',
}

/** Accepts `?language=a,b` and `?language=a&language=b`; trims and lower-cases. */
function toLanguageList({ value }: { value: unknown }) {
  const raw = Array.isArray(value) ? value : [value];

  return raw
    .flatMap((entry) => (typeof entry === 'string' ? entry.split(',') : entry))
    .map((entry) =>
      typeof entry === 'string' ? entry.trim().toLowerCase() : entry,
    )
    .filter((entry) => entry !== '');
}

export class GetExercisesDto extends SearchDto {
  @IsOptional()
  @IsUUID()
  learningPathId?: string;

  @IsOptional()
  @IsUUID()
  courseId?: string;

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

  @IsOptional()
  @Transform(toLanguageList)
  @ArrayNotEmpty()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  language?: string[];

  /** The current user's own progress on each exercise. */
  @IsOptional()
  @IsEnum(ExerciseProgressFilter)
  progress?: ExerciseProgressFilter;

  /** `curriculum`: learning path, course, module, then exercise position. `orderBy` takes precedence. */
  @IsOptional()
  @IsEnum(ExerciseSort)
  sort?: ExerciseSort;
}
