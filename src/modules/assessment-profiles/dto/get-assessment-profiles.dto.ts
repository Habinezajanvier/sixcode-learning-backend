import { IsEnum, IsOptional } from 'class-validator';

import { AssessmentType } from '@/common/constants.common';
import { SearchDto } from '@/common/pagination.dto';

export class GetAssessmentProfilesDto extends SearchDto {
  @IsOptional()
  @IsEnum(AssessmentType)
  assessmentType?: AssessmentType;
}
