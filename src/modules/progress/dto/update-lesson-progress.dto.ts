import { IsEnum } from 'class-validator';

import { LessonProgressStatus } from '@/common/constants.common';

export class UpdateLessonProgressDto {
  @IsEnum(LessonProgressStatus)
  status: LessonProgressStatus;
}
