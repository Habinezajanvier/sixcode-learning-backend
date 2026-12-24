import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import {
  AssessmentType,
  FeedbackVisibility,
  GradingStrategy,
  RoundingMode,
} from '@/common/constants.common';
import { ComparisonConfigDto } from './comparison.dto';

export class CreateAssessmentProfileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsEnum(AssessmentType)
  assessmentType: AssessmentType;

  @IsOptional()
  @IsEnum(GradingStrategy)
  gradingStrategy?: GradingStrategy;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  passingPercentage?: number;

  @IsOptional()
  @IsBoolean()
  weightedTestCases?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2)
  scorePrecision?: number;

  @IsOptional()
  @IsEnum(RoundingMode)
  roundingMode?: RoundingMode;

  @IsOptional()
  @IsBoolean()
  stopOnFirstFailure?: boolean;

  @IsOptional()
  @IsEnum(FeedbackVisibility)
  feedbackVisibility?: FeedbackVisibility;

  @IsOptional()
  @IsBoolean()
  requiresManualReview?: boolean;

  @ValidateNested()
  @Type(() => ComparisonConfigDto)
  comparison: ComparisonConfigDto;

  @IsOptional()
  @IsInt()
  @Min(1)
  timeout?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  maxTestCases?: number;

  @IsOptional()
  @IsObject()
  configuration?: Record<string, unknown>;
}
