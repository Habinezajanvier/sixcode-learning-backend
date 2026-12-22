import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';

import { BaseModel } from './base.models';
import { CourseEntity } from './courses.models';
import { ExerciseEntity } from './exercises.models';
import { LessonEntity } from './lessons.models';

@Entity('modules')
@Index(['courseId', 'position'])
export class ModuleEntity extends BaseModel {
  @Column({ name: 'course_id', type: 'uuid' })
  courseId: string;

  @ManyToOne(() => CourseEntity, (course) => course.modules, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'course_id' })
  course: CourseEntity;

  @Column({ length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'int', default: 0 })
  position: number;

  @OneToMany(() => LessonEntity, (lesson) => lesson.module)
  lessons: LessonEntity[];

  @OneToMany(() => ExerciseEntity, (exercise) => exercise.module)
  exercises: ExerciseEntity[];
}
