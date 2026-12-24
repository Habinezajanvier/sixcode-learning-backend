import { IsOptional, IsString, MaxLength } from 'class-validator';

export class AssignReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reviewerReference?: string | null;
}
