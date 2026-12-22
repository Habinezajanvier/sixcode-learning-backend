import { IsEnum, IsOptional, IsUUID } from 'class-validator';

import { SubmissionStatus } from '@/common/constants.common';
import { PaginationDto } from '@/common/pagination.dto';

export class GetSubmissionsDto extends PaginationDto {
  @IsOptional()
  @IsUUID()
  exerciseId?: string;

  @IsOptional()
  @IsEnum(SubmissionStatus)
  status?: SubmissionStatus;
}
