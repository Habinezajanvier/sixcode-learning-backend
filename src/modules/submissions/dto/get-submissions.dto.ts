import { IsEnum, IsOptional, IsUUID } from 'class-validator';

import { SubmissionContext, SubmissionStatus } from '@/common/constants.common';
import { PaginationDto } from '@/common/pagination.dto';

export class GetSubmissionsDto extends PaginationDto {
  @IsOptional()
  @IsUUID()
  exerciseId?: string;

  @IsOptional()
  @IsEnum(SubmissionStatus)
  status?: SubmissionStatus;

  @IsOptional()
  @IsEnum(SubmissionContext)
  context?: SubmissionContext;
}
