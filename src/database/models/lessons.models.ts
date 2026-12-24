import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import {
  EmbedProvider,
  InteractiveKind,
  LessonContentType,
  VideoProvider,
  VideoSourceKind,
} from '../../common/constants.common';
import { enumCheck } from '../../utils/enum';
import { BaseModel } from './base.models';
import { ModuleEntity } from './modules.models';

export type VideoSource =
  | { kind: VideoSourceKind.EXTERNAL; provider: VideoProvider; url: string }
  | { kind: VideoSourceKind.FILE; fileId: string };

export interface VideoCaption {
  /** BCP 47 language tag, e.g. `en` or `pt-BR`. */
  language: string;
  fileId: string;
}

export interface VideoPayload {
  source: VideoSource;
  durationSeconds?: number;
  posterFileId?: string;
  captions?: VideoCaption[];
}

export type InteractivePayload =
  | { kind: InteractiveKind.EXERCISE; exerciseId: string }
  | {
      kind: InteractiveKind.EMBED;
      provider: EmbedProvider;
      url: string;
      height?: number;
    };

export type LessonPayload = VideoPayload | InteractivePayload;

/** Markdown lessons carry no payload; video and interactive lessons need one. */
export const LESSON_PAYLOAD_CHECK = `("content_type" = '${LessonContentType.MARKDOWN}' AND "payload" IS NULL) OR ("content_type" <> '${LessonContentType.MARKDOWN}' AND "payload" IS NOT NULL)`;

@Entity('lessons')
@Index(['moduleId', 'position'])
@Check(enumCheck('content_type', LessonContentType))
@Check(LESSON_PAYLOAD_CHECK)
export class LessonEntity extends BaseModel {
  @Column({ name: 'module_id', type: 'uuid' })
  moduleId: string;

  @ManyToOne(() => ModuleEntity, (module) => module.lessons, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'module_id' })
  module: ModuleEntity;

  @Column({ length: 255 })
  title: string;

  /** Markdown body. For video and interactive lessons, the notes shown alongside. */
  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({
    name: 'content_type',
    type: 'varchar',
    length: 50,
    default: LessonContentType.MARKDOWN,
  })
  contentType: LessonContentType;

  /** Typed, per-content-type data: see `VideoPayload` and `InteractivePayload`. */
  @Column({ type: 'jsonb', nullable: true })
  payload: LessonPayload | null;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ name: 'estimated_duration', type: 'int', nullable: true })
  estimatedDuration: number | null;
}
