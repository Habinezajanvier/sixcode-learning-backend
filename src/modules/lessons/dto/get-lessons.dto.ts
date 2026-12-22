import { IsEnum, IsOptional, IsUUID } from 'class-validator';

import { LessonContentType } from '@/common/constants.common';
import { SearchDto } from '@/common/pagination.dto';

export class GetLessonsDto extends SearchDto {
  @IsOptional()
  @IsUUID()
  moduleId?: string;

  @IsOptional()
  @IsEnum(LessonContentType)
  contentType?: LessonContentType;
}
