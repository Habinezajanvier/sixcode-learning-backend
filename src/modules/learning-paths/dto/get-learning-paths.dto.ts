import { IsEnum, IsOptional } from 'class-validator';

import { Difficulty, PublicationStatus } from '@/common/constants.common';
import { SearchDto } from '@/common/pagination.dto';

export class GetLearningPathsDto extends SearchDto {
  @IsOptional()
  @IsEnum(PublicationStatus)
  status?: PublicationStatus;

  @IsOptional()
  @IsEnum(Difficulty)
  difficulty?: Difficulty;
}
