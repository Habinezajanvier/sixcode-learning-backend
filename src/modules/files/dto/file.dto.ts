import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

import { FileStatus } from '@/common/constants.common';
import { SearchDto } from '@/common/pagination.dto';
import { ENTITY_TYPE_PATTERN, RESOURCE_NAME_PATTERN } from '../file-attachment';

const MAX_METADATA_LENGTH = 4096;

function parseJsonObject({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') return value;
  if (value.length > MAX_METADATA_LENGTH) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export class AttachFileDto {
  @IsString()
  @Matches(RESOURCE_NAME_PATTERN)
  resourceName: string;

  @IsString()
  @Matches(ENTITY_TYPE_PATTERN)
  entityType: string;

  @IsUUID()
  entityId: string;
}

function hasAttachTarget(dto: UploadFileDto): boolean {
  return (
    dto.resourceName !== undefined ||
    dto.entityType !== undefined ||
    dto.entityId !== undefined
  );
}

export class UploadFileDto {
  @ValidateIf(hasAttachTarget)
  @IsString()
  @Matches(RESOURCE_NAME_PATTERN)
  resourceName?: string;

  @ValidateIf(hasAttachTarget)
  @IsString()
  @Matches(ENTITY_TYPE_PATTERN)
  entityType?: string;

  @ValidateIf(hasAttachTarget)
  @IsUUID()
  entityId?: string;

  @IsOptional()
  @Transform(parseJsonObject)
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class GetFilesDto extends SearchDto {
  @IsOptional()
  @IsEnum(FileStatus)
  status?: FileStatus;

  @IsOptional()
  @IsString()
  @MaxLength(127)
  mimeType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  extension?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  uploadedBy?: string;

  @IsOptional()
  @IsString()
  @Matches(RESOURCE_NAME_PATTERN)
  resourceName?: string;

  @IsOptional()
  @IsString()
  @Matches(ENTITY_TYPE_PATTERN)
  entityType?: string;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

export class DownloadFileDto {
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  inline?: boolean;
}

export class FileAttachmentParamsDto extends AttachFileDto {
  @IsUUID()
  id: string;
}
