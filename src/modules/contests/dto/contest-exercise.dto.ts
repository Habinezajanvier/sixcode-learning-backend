import { OmitType, PartialType } from '@nestjs/swagger';
import {
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateContestExerciseDto {
  @IsUUID()
  exerciseId: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  exerciseVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  assessmentProfileVersion?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  maximumScore?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  scoringWeight?: number;

  @IsOptional()
  @IsObject()
  configuration?: Record<string, unknown>;
}

export class UpdateContestExerciseDto extends PartialType(
  OmitType(CreateContestExerciseDto, ['exerciseId'] as const),
) {}
