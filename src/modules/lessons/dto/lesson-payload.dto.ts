import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
  type ValidationArguments,
} from 'class-validator';

import {
  EmbedProvider,
  InteractiveKind,
  VideoProvider,
  VideoSourceKind,
} from '@/common/constants.common';

const MAX_URL_LENGTH = 2048;
const MAX_CAPTIONS = 20;
const MAX_VIDEO_SECONDS = 24 * 60 * 60;
const BCP47_PATTERN = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/;

export const VIDEO_PROVIDER_HOSTS: Record<VideoProvider, string[]> = {
  [VideoProvider.YOUTUBE]: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
  [VideoProvider.VIMEO]: ['vimeo.com'],
};

export const EMBED_PROVIDER_HOSTS: Record<EmbedProvider, string[]> = {
  [EmbedProvider.CODEPEN]: ['codepen.io'],
  [EmbedProvider.STACKBLITZ]: ['stackblitz.com'],
  [EmbedProvider.CODESANDBOX]: ['codesandbox.io', 'csb.app'],
};

function isHostOf(value: unknown, hosts: string[] | undefined): boolean {
  if (typeof value !== 'string' || !hosts) return false;
  try {
    const { protocol, hostname } = new URL(value);
    return (
      protocol === 'https:' &&
      hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))
    );
  } catch {
    return false;
  }
}

/** The URL must be https and on a host belonging to the object's `provider`. */
function IsProviderUrl(hostsByProvider: Record<string, string[]>) {
  return ValidateBy({
    name: 'isProviderUrl',
    validator: {
      validate: (value: unknown, args?: ValidationArguments) => {
        const { provider } = (args?.object ?? {}) as { provider?: string };
        return isHostOf(value, provider ? hostsByProvider[provider] : []);
      },
      defaultMessage: (args?: ValidationArguments) => {
        const { provider } = (args?.object ?? {}) as { provider?: string };
        return `${args?.property} must be an https URL on ${provider ?? 'the provider'}'s domain`;
      },
    },
  });
}

export class ExternalVideoSourceDto {
  @IsIn([VideoSourceKind.EXTERNAL])
  kind: VideoSourceKind.EXTERNAL;

  @IsEnum(VideoProvider)
  provider: VideoProvider;

  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(MAX_URL_LENGTH)
  @IsProviderUrl(VIDEO_PROVIDER_HOSTS)
  url: string;
}

export class FileVideoSourceDto {
  @IsIn([VideoSourceKind.FILE])
  kind: VideoSourceKind.FILE;

  @IsUUID()
  fileId: string;
}

export class VideoCaptionDto {
  @IsString()
  @Matches(BCP47_PATTERN, { message: 'language must be a BCP 47 tag' })
  language: string;

  @IsUUID()
  fileId: string;
}

export class VideoPayloadDto {
  /** `ExternalVideoSourceDto` or `FileVideoSourceDto`, chosen by `kind`. */
  @IsObject()
  source: ExternalVideoSourceDto | FileVideoSourceDto;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_VIDEO_SECONDS)
  durationSeconds?: number;

  @IsOptional()
  @IsUUID()
  posterFileId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CAPTIONS)
  @ValidateNested({ each: true })
  @Type(() => VideoCaptionDto)
  captions?: VideoCaptionDto[];
}

export class ExerciseInteractivePayloadDto {
  @IsIn([InteractiveKind.EXERCISE])
  kind: InteractiveKind.EXERCISE;

  @IsUUID()
  exerciseId: string;
}

export class EmbedInteractivePayloadDto {
  @IsIn([InteractiveKind.EMBED])
  kind: InteractiveKind.EMBED;

  @IsEnum(EmbedProvider)
  provider: EmbedProvider;

  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(MAX_URL_LENGTH)
  @IsProviderUrl(EMBED_PROVIDER_HOSTS)
  url: string;

  /** Preferred iframe height in pixels. */
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(2000)
  height?: number;
}

export const VIDEO_SOURCE_DTOS = {
  [VideoSourceKind.EXTERNAL]: ExternalVideoSourceDto,
  [VideoSourceKind.FILE]: FileVideoSourceDto,
};

export const INTERACTIVE_PAYLOAD_DTOS = {
  [InteractiveKind.EXERCISE]: ExerciseInteractivePayloadDto,
  [InteractiveKind.EMBED]: EmbedInteractivePayloadDto,
};
