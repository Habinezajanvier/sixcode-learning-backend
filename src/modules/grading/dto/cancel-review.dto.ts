import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  reason?: string;
}
