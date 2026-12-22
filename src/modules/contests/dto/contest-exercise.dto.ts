import { OmitType, PartialType } from '@nestjs/swagger';
import {
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateContestExerciseDto {
  @IsUUID()
  exerciseId: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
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
