import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { LessonContentType } from '../../common/constants.common';
import { enumCheck } from '../../utils/enum';
import { BaseModel } from './base.models';
import { ModuleEntity } from './modules.models';

@Entity('lessons')
@Index(['moduleId', 'position'])
@Check(enumCheck('content_type', LessonContentType))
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

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({
    name: 'content_type',
    type: 'varchar',
    length: 50,
    default: LessonContentType.MARKDOWN,
  })
  contentType: LessonContentType;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ name: 'estimated_duration', type: 'int', nullable: true })
  estimatedDuration: number | null;
}
