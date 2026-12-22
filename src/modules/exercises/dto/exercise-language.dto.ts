import { OmitType, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsUUID, Min } from 'class-validator';

export class CreateExerciseLanguageDto {
  @IsUUID()
  executionProfileId: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

export class UpdateExerciseLanguageDto extends PartialType(
  OmitType(CreateExerciseLanguageDto, ['executionProfileId'] as const),
) {}
