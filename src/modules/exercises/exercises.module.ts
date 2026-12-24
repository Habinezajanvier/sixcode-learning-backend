import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AssessmentProfileEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import {
  ExerciseEntity,
  ExerciseFileEntity,
  ExerciseLanguageEntity,
} from '@/database/models/exercises.models';
import { LessonEntity } from '@/database/models/lessons.models';
import { ExercisesController } from './exercises.controller';
import { ExercisesService } from './exercises.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AssessmentProfileEntity,
      ExerciseEntity,
      ExerciseFileEntity,
      ExerciseLanguageEntity,
      LessonEntity,
      TestCaseEntity,
    ]),
  ],
  controllers: [ExercisesController],
  providers: [ExercisesService],
  exports: [ExercisesService],
})
export class ExercisesModule {}
