import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import {
  ExecutionMode,
  ExecutionProvider,
  NetworkAccess,
  RuntimeType,
} from '@/common/constants.common';

export class ExecutionSandboxDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  allowedCapabilities?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  restrictedCapabilities?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  readOnlyPaths?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  writablePaths?: string[];

  @IsOptional()
  @IsInt()
  @Min(1)
  maxProcesses?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxFileSize?: number;
}

export class CreateExecutionProfileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsEnum(RuntimeType)
  runtimeType: RuntimeType;

  @IsEnum(ExecutionProvider)
  provider: ExecutionProvider;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  language: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  languageVersion?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  providerLanguageKey?: string | null;

  @IsEnum(ExecutionMode)
  executionMode: ExecutionMode;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  entryPoint?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  compileCommand?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  runCommand?: string | null;

  @IsInt()
  @Min(1)
  timeLimit: number;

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
  @IsInt()
  @Min(1)
  maxOutputSize?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxSourceSize?: number;

  @IsOptional()
  @IsObject()
  environment?: Record<string, string>;

  @IsOptional()
  @IsEnum(NetworkAccess)
  networkAccess?: NetworkAccess;

  @IsOptional()
  @ValidateNested()
  @Type(() => ExecutionSandboxDto)
  sandbox?: ExecutionSandboxDto;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  maxRetries?: number;

  @IsOptional()
  @IsObject()
  configuration?: Record<string, unknown>;
}
