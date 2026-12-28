import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ExerciseEntity } from '@/database/models/exercises.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { AssessmentProfilesModule } from '../assessment-profiles/assessment-profiles.module';
import { AssessmentModule } from '../assessment/assessment.module';
import { ExecutionJobsModule } from '../execution-jobs/execution-jobs.module';
import { ProgressModule } from '../progress/progress.module';
import { AcademySubmissionsController } from './academy-submissions.controller';
import { SubmissionHistoryService } from './submission-history.service';
import {
  loadSubmissionSettings,
  SUBMISSION_SETTINGS,
} from './submissions.config';
import { SubmissionsController } from './submissions.controller';
import { SubmissionsService } from './submissions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([SubmissionEntity, ExerciseEntity]),
    ProgressModule,
    AssessmentProfilesModule,
    AssessmentModule,
    ExecutionJobsModule,
  ],
  controllers: [SubmissionsController, AcademySubmissionsController],
  providers: [
    {
      provide: SUBMISSION_SETTINGS,
      inject: [ConfigService],
      useFactory: loadSubmissionSettings,
    },
    SubmissionsService,
    SubmissionHistoryService,
  ],
  exports: [SubmissionsService, SubmissionHistoryService],
})
export class SubmissionsModule {}
