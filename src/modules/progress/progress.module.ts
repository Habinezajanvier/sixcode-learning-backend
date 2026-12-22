import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CourseEntity } from '@/database/models/courses.models';
import { LearningPathEntity } from '@/database/models/learning-paths.models';
import { LessonEntity } from '@/database/models/lessons.models';
import {
  EnrollmentEntity,
  ExerciseProgressEntity,
  LessonProgressEntity,
} from '@/database/models/progress.models';
import { ProgressController } from './progress.controller';
import { ProgressService } from './progress.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EnrollmentEntity,
      LessonProgressEntity,
      ExerciseProgressEntity,
      LearningPathEntity,
      CourseEntity,
      LessonEntity,
    ]),
  ],
  controllers: [ProgressController],
  providers: [ProgressService],
  exports: [ProgressService],
})
export class ProgressModule {}
