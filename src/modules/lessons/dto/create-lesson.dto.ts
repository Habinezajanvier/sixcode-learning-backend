import { ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

import { LessonContentType } from '@/common/constants.common';
import {
  EmbedInteractivePayloadDto,
  ExerciseInteractivePayloadDto,
  VideoPayloadDto,
} from './lesson-payload.dto';

export class CreateLessonDto {
  @IsUUID()
  moduleId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsEnum(LessonContentType)
  contentType?: LessonContentType;

  /**
   * Required for video and interactive lessons, null for markdown. Its shape
   * depends on contentType and is checked by the lessons service.
   */
  @ApiPropertyOptional({
    nullable: true,
    oneOf: [
      { $ref: getSchemaPath(VideoPayloadDto) },
      { $ref: getSchemaPath(ExerciseInteractivePayloadDto) },
      { $ref: getSchemaPath(EmbedInteractivePayloadDto) },
    ],
  })
  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown> | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  estimatedDuration?: number;
}
