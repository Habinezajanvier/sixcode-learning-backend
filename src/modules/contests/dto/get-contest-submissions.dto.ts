import { IsOptional, IsUUID } from 'class-validator';

import { PaginationDto } from '@/common/pagination.dto';

export class GetContestSubmissionsDto extends PaginationDto {
  @IsOptional()
  @IsUUID()
  contestExerciseId?: string;
}
