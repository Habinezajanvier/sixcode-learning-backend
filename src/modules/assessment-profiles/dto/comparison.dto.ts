import { IsBoolean, IsEnum, IsNumber, IsOptional, Min } from 'class-validator';

import { ComparisonMode } from '@/common/constants.common';

export class ComparisonConfigDto {
  @IsEnum(ComparisonMode)
  mode: ComparisonMode;

  @IsBoolean()
  caseSensitive: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  numericTolerance?: number;
}
