import { IsEnum, IsOptional } from 'class-validator';

import {
  ContestParticipantStatus,
  ContestStatus,
  ContestVisibility,
} from '@/common/constants.common';
import { PaginationDto, SearchDto } from '@/common/pagination.dto';

export class GetContestsDto extends SearchDto {
  @IsOptional()
  @IsEnum(ContestStatus)
  status?: ContestStatus;

  @IsOptional()
  @IsEnum(ContestVisibility)
  visibility?: ContestVisibility;
}

export class GetContestParticipantsDto extends PaginationDto {
  @IsOptional()
  @IsEnum(ContestParticipantStatus)
  status?: ContestParticipantStatus;
}
