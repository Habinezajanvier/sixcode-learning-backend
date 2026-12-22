import { IsOptional, IsUUID } from 'class-validator';

import { SearchDto } from '@/common/pagination.dto';

export class GetModulesDto extends SearchDto {
  @IsOptional()
  @IsUUID()
  courseId?: string;
}
