import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

import { ReviewStatus } from '@/common/constants.common';
import { PaginationDto } from '@/common/pagination.dto';

export class GetReviewsDto extends PaginationDto {
  @IsOptional()
  @IsEnum(ReviewStatus)
  status?: ReviewStatus;

  @IsOptional()
  @IsUUID()
  exerciseId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reviewerReference?: string;
}
