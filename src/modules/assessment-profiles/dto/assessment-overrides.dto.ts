import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { FeedbackVisibility, GradingStrategy } from '@/common/constants.common';
import { ComparisonConfigDto } from './comparison.dto';

export class AssessmentOverridesDto {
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
  stopOnFirstFailure?: boolean;

  @IsOptional()
  @IsEnum(FeedbackVisibility)
  feedbackVisibility?: FeedbackVisibility;

  @IsOptional()
  @IsBoolean()
  requiresManualReview?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => ComparisonConfigDto)
  comparison?: ComparisonConfigDto;

  @IsOptional()
  @IsInt()
  @Min(1)
  timeout?: number;
}
