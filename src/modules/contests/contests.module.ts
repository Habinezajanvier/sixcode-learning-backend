import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  ContestEntity,
  ContestEventEntity,
  ContestExerciseEntity,
  ContestParticipantEntity,
  ContestResultEntity,
  ContestSubmissionEntity,
} from '@/database/models/contests.models';
import { SubmissionsModule } from '../submissions/submissions.module';
import { ContestParticipationController } from './contest-participation.controller';
import { ContestParticipationService } from './contest-participation.service';
import { ContestsController } from './contests.controller';
import { ContestsService } from './contests.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContestEntity,
      ContestExerciseEntity,
      ContestParticipantEntity,
      ContestSubmissionEntity,
      ContestResultEntity,
      ContestEventEntity,
    ]),
    SubmissionsModule,
  ],
  controllers: [ContestsController, ContestParticipationController],
  providers: [ContestsService, ContestParticipationService],
  exports: [ContestsService],
})
export class ContestsModule {}
