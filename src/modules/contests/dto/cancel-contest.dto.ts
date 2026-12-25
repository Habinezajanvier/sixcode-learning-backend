import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelContestDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
