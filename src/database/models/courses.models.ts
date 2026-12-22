import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';

import { PublicationStatus } from '../../common/constants.common';
import { enumCheck } from '../../utils/enum';
import { BaseModel } from './base.models';
import { LearningPathEntity } from './learning-paths.models';
import { ModuleEntity } from './modules.models';

@Entity('courses')
@Index(['learningPathId', 'position'])
@Check(enumCheck('status', PublicationStatus))
export class CourseEntity extends BaseModel {
  @Column({ name: 'learning_path_id', type: 'uuid' })
  learningPathId: string;

  @ManyToOne(() => LearningPathEntity, (path) => path.courses, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'learning_path_id' })
  learningPath: LearningPathEntity;

  @Column({ length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ type: 'varchar', length: 50, default: PublicationStatus.DRAFT })
  status: PublicationStatus;

  @OneToMany(() => ModuleEntity, (module) => module.course)
  modules: ModuleEntity[];
}
