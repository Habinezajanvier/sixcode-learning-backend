import {
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CompleteReviewDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  awardedScore: number;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  comments?: string;
}
