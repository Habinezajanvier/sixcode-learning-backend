import { Check, Column, Entity, Index, OneToMany } from 'typeorm';

import { Difficulty, PublicationStatus } from '../../common/constants.common';
import { enumCheck } from '../../utils/enum';
import { BaseModel } from './base.models';
import { CourseEntity } from './courses.models';

@Entity('learning_paths')
@Check(enumCheck('difficulty', Difficulty))
@Check(enumCheck('status', PublicationStatus))
export class LearningPathEntity extends BaseModel {
  @Column({ length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 50 })
  difficulty: Difficulty;

  @Column({ type: 'varchar', length: 50, default: PublicationStatus.DRAFT })
  @Index()
  status: PublicationStatus;

  @OneToMany(() => CourseEntity, (course) => course.learningPath)
  courses: CourseEntity[];
}
