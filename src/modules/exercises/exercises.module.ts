import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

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
      ExerciseEntity,
      ExerciseFileEntity,
      ExerciseLanguageEntity,
      LessonEntity,
    ]),
  ],
  controllers: [ExercisesController],
  providers: [ExercisesService],
  exports: [ExercisesService],
})
export class ExercisesModule {}
