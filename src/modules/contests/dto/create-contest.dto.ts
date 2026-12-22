import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

import { ContestStatus, ContestVisibility } from '@/common/constants.common';

export class CreateContestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  instructions?: string;

  @Type(() => Date)
  @IsDate()
  startAt: Date;

  @Type(() => Date)
  @IsDate()
  endAt: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  registrationStartAt?: Date | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  registrationEndAt?: Date | null;

  @IsOptional()
  @IsEnum(ContestStatus)
  status?: ContestStatus;

  @IsOptional()
  @IsEnum(ContestVisibility)
  visibility?: ContestVisibility;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxParticipants?: number | null;

  @IsOptional()
  @IsObject()
  scoringConfiguration?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  rankingConfiguration?: Record<string, unknown>;
}
