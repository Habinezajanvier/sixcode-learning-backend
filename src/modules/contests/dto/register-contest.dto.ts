import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RegisterContestDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  inviteCode?: string;
}
