import { IsEnum, IsOptional, IsUUID } from 'class-validator';

import { PublicationStatus } from '@/common/constants.common';
import { SearchDto } from '@/common/pagination.dto';

export class GetCoursesDto extends SearchDto {
  @IsOptional()
  @IsUUID()
  learningPathId?: string;

  @IsOptional()
  @IsEnum(PublicationStatus)
  status?: PublicationStatus;
}
