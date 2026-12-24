import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ExerciseEntity } from '@/database/models/exercises.models';
import { LessonEntity } from '@/database/models/lessons.models';
import { FilesModule } from '../files/files.module';
import { LessonsController } from './lessons.controller';
import { LessonsService } from './lessons.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([LessonEntity, ExerciseEntity]),
    FilesModule,
  ],
  controllers: [LessonsController],
  providers: [LessonsService],
  exports: [LessonsService],
})
export class LessonsModule {}
