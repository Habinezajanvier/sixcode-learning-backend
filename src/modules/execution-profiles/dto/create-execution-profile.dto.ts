import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

import { ExecutionMode, RuntimeType } from '@/common/constants.common';

export class CreateExecutionProfileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsEnum(RuntimeType)
  runtimeType: RuntimeType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  technology: string;

  @IsEnum(ExecutionMode)
  executionMode: ExecutionMode;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  entryPoint?: string;

  @IsInt()
  @Min(1)
  timeout: number;

  @IsInt()
  @Min(1)
  memoryLimit: number;

  @IsInt()
  @Min(1)
  cpuLimit: number;

  @IsOptional()
  @IsObject()
  configuration?: Record<string, unknown>;
}
