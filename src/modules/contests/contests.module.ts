import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  ContestEntity,
  ContestEventEntity,
  ContestExerciseEntity,
  ContestExerciseScoreEntity,
  ContestParticipantEntity,
  ContestResultEntity,
  ContestSubmissionEntity,
} from '@/database/models/contests.models';
import { AuthModule } from '../auth/auth.module';
import { ExercisesModule } from '../exercises/exercises.module';
import { SubmissionsModule } from '../submissions/submissions.module';
import { ContestLeaderboardService } from './contest-leaderboard.service';
import { ContestParticipationController } from './contest-participation.controller';
import { ContestParticipationService } from './contest-participation.service';
import { ContestsController } from './contests.controller';
import { ContestsService } from './contests.service';
import { LeaderboardGateway } from './leaderboard.gateway';
import { LeaderboardListener } from './leaderboard-listener.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContestEntity,
      ContestExerciseEntity,
      ContestParticipantEntity,
      ContestSubmissionEntity,
      ContestResultEntity,
      ContestExerciseScoreEntity,
      ContestEventEntity,
    ]),
    AuthModule,
    ExercisesModule,
    SubmissionsModule,
  ],
  controllers: [ContestsController, ContestParticipationController],
  providers: [
    ContestsService,
    ContestParticipationService,
    ContestLeaderboardService,
    LeaderboardListener,
    LeaderboardGateway,
  ],
  exports: [ContestsService],
})
export class ContestsModule {}
