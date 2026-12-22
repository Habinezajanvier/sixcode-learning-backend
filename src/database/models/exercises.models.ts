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
  ExerciseVisibility,
  PublicationStatus,
} from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import type { AssessmentOverrides } from './assessment.models';
import { AssessmentProfileEntity } from './assessment.models';
import { BaseModel } from './base.models';
import { ExecutionProfileEntity } from './execution.models';
import { LessonEntity } from './lessons.models';
import { ModuleEntity } from './modules.models';

export interface ExerciseSample {
  input: string;
  output: string;
  explanation?: string;
}

@Entity('exercises')
@Index(['moduleId', 'position'])
@Check(enumCheck('difficulty', Difficulty))
@Check(enumCheck('exercise_type', ExerciseType))
@Check(enumCheck('status', PublicationStatus))
@Check(enumCheck('visibility', ExerciseVisibility))
@Check('"max_score" > 0')
@Check('"time_limit" IS NULL OR "time_limit" > 0')
@Check('"memory_limit" IS NULL OR "memory_limit" > 0')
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

  @Column({ name: 'input_description', type: 'text', nullable: true })
  inputDescription: string | null;

  @Column({ name: 'output_description', type: 'text', nullable: true })
  outputDescription: string | null;

  @Column({ type: 'jsonb', default: [] })
  samples: ExerciseSample[];

  @Column({ type: 'varchar', length: 50 })
  difficulty: Difficulty;

  @Column({
    name: 'exercise_type',
    type: 'varchar',
    length: 50,
    default: ExerciseType.CODING,
  })
  exerciseType: ExerciseType;

  @Column({ name: 'assessment_profile_id', type: 'uuid', nullable: true })
  @Index()
  assessmentProfileId: string | null;

  @ManyToOne(() => AssessmentProfileEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'assessment_profile_id' })
  assessmentProfile: AssessmentProfileEntity | null;

  @Column({ name: 'assessment_overrides', type: 'jsonb', default: {} })
  assessmentOverrides: AssessmentOverrides;

  @Column({
    name: 'max_score',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 100,
    transformer: decimalTransformer,
  })
  maxScore: number;

  @Column({
    name: 'time_limit',
    type: 'int',
    nullable: true,
    comment: 'milliseconds',
  })
  timeLimit: number | null;

  @Column({
    name: 'memory_limit',
    type: 'int',
    nullable: true,
    comment: 'megabytes',
  })
  memoryLimit: number | null;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ type: 'varchar', length: 50, default: PublicationStatus.DRAFT })
  status: PublicationStatus;

  @Column({
    type: 'varchar',
    length: 50,
    default: ExerciseVisibility.PUBLIC,
  })
  visibility: ExerciseVisibility;

  @OneToMany(() => ExerciseLanguageEntity, (language) => language.exercise)
  languages: ExerciseLanguageEntity[];

  @OneToMany(() => ExerciseFileEntity, (file) => file.exercise)
  files: ExerciseFileEntity[];
}

@Entity('exercise_languages')
@Index(['exerciseId', 'executionProfileId'], { unique: true })
@Index(['exerciseId'], { unique: true, where: '"is_default" = true' })
export class ExerciseLanguageEntity extends BaseModel {
  @Column({ name: 'exercise_id', type: 'uuid' })
  exerciseId: string;

  @ManyToOne(() => ExerciseEntity, (exercise) => exercise.languages, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'exercise_id' })
  exercise: ExerciseEntity;

  @Column({ name: 'execution_profile_id', type: 'uuid' })
  @Index()
  executionProfileId: string;

  @ManyToOne(() => ExecutionProfileEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'execution_profile_id' })
  executionProfile: ExecutionProfileEntity;

  @Column({ name: 'is_default', default: false })
  isDefault: boolean;

  @Column({ type: 'int', default: 0 })
  position: number;
}

@Entity('exercise_files')
@Index(['exerciseId', 'filePath'], {
  unique: true,
  where: '"exercise_language_id" IS NULL',
})
@Index(['exerciseLanguageId', 'filePath'], {
  unique: true,
  where: '"exercise_language_id" IS NOT NULL',
})
@Index(['exerciseId'], {
  unique: true,
  where: '"is_entry_point" = true AND "exercise_language_id" IS NULL',
})
@Index(['exerciseLanguageId'], {
  unique: true,
  where: '"is_entry_point" = true',
})
export class ExerciseFileEntity extends BaseModel {
  @Column({ name: 'exercise_id', type: 'uuid' })
  exerciseId: string;

  @ManyToOne(() => ExerciseEntity, (exercise) => exercise.files, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'exercise_id' })
  exercise: ExerciseEntity;

  @Column({ name: 'exercise_language_id', type: 'uuid', nullable: true })
  exerciseLanguageId: string | null;

  @ManyToOne(() => ExerciseLanguageEntity, {
    nullable: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'exercise_language_id' })
  exerciseLanguage: ExerciseLanguageEntity | null;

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

  @Column({ name: 'is_required', default: false })
  isRequired: boolean;
}
