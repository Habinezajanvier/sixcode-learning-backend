import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Allow,
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { TestType } from '@/common/constants.common';
import { ComparisonConfigDto } from './comparison.dto';

const MAX_TEXT_LENGTH = 1_000_000;

export class FunctionInvocationDto {
  @IsString()
  @MaxLength(255)
  @Matches(/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/, {
    message: 'functionName must be an identifier',
  })
  functionName: string;

  @IsArray()
  @ArrayMaxSize(50)
  arguments: unknown[];
}

export class ExpectedValueDto {
  @Allow()
  value: unknown;
}

export class CreateTestCaseDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsEnum(TestType)
  testType: TestType;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXT_LENGTH)
  input?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXT_LENGTH)
  expectedOutput?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => FunctionInvocationDto)
  invocation?: FunctionInvocationDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => ExpectedValueDto)
  expectedResult?: ExpectedValueDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => ComparisonConfigDto)
  comparison?: ComparisonConfigDto | null;

  @IsOptional()
  @IsBoolean()
  isHidden?: boolean;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  weight?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  timeLimit?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  memoryLimit?: number | null;

  @IsOptional()
  @IsObject()
  configuration?: Record<string, unknown>;
}

export class UpdateTestCaseDto extends PartialType(CreateTestCaseDto) {}
