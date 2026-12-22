import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';

import {
  Difficulty,
  ExerciseType,
  PublicationStatus,
} from '../../common/constants.common';
import { enumCheck } from '../../utils/enum';
import { AssessmentProfileEntity } from './assessment.models';
import { BaseModel } from './base.models';
import { ExecutionProfileEntity } from './execution.models';
import { LessonEntity } from './lessons.models';
import { ModuleEntity } from './modules.models';

@Entity('exercises')
@Index(['moduleId', 'position'])
@Check(enumCheck('difficulty', Difficulty))
@Check(enumCheck('exercise_type', ExerciseType))
@Check(enumCheck('status', PublicationStatus))
export class ExerciseEntity extends BaseModel {
  @Column({ name: 'module_id', type: 'uuid' })
  moduleId: string;

  @ManyToOne(() => ModuleEntity, (module) => module.exercises, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'module_id' })
  module: ModuleEntity;

  @Column({ name: 'lesson_id', type: 'uuid', nullable: true })
  @Index()
  lessonId: string | null;

  @ManyToOne(() => LessonEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'lesson_id' })
  lesson: LessonEntity | null;

  @Column({ length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  @Column({ type: 'varchar', length: 50 })
  difficulty: Difficulty;

  @Column({
    name: 'exercise_type',
    type: 'varchar',
    length: 50,
    default: ExerciseType.CODING,
  })
  exerciseType: ExerciseType;

  @Column({ name: 'execution_profile_id', type: 'uuid', nullable: true })
  @Index()
  executionProfileId: string | null;

  @ManyToOne(() => ExecutionProfileEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'execution_profile_id' })
  executionProfile: ExecutionProfileEntity | null;

  @Column({ name: 'assessment_profile_id', type: 'uuid', nullable: true })
  @Index()
  assessmentProfileId: string | null;

  @ManyToOne(() => AssessmentProfileEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'assessment_profile_id' })
  assessmentProfile: AssessmentProfileEntity | null;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ type: 'varchar', length: 50, default: PublicationStatus.DRAFT })
  status: PublicationStatus;

  @OneToMany(() => ExerciseFileEntity, (file) => file.exercise)
  files: ExerciseFileEntity[];
}

@Entity('exercise_files')
@Index(['exerciseId', 'filePath'], { unique: true })
@Index(['exerciseId'], { unique: true, where: '"is_entry_point" = true' })
export class ExerciseFileEntity extends BaseModel {
  @Column({ name: 'exercise_id', type: 'uuid' })
  exerciseId: string;

  @ManyToOne(() => ExerciseEntity, (exercise) => exercise.files, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'exercise_id' })
  exercise: ExerciseEntity;

  @Column({ name: 'file_path', length: 500 })
  filePath: string;

  @Column({ type: 'text', default: '' })
  content: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  language: string | null;

  @Column({ name: 'is_entry_point', default: false })
  isEntryPoint: boolean;

  @Column({ name: 'is_read_only', default: false })
  isReadOnly: boolean;
}
