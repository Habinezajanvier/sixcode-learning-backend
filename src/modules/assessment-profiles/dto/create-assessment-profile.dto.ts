import {
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

import { AssessmentType } from '@/common/constants.common';

export class CreateAssessmentProfileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsEnum(AssessmentType)
  assessmentType: AssessmentType;

  @IsOptional()
  @IsObject()
  configuration?: Record<string, unknown>;
}
