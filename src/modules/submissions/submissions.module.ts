import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ExerciseEntity } from '@/database/models/exercises.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { AssessmentProfilesModule } from '../assessment-profiles/assessment-profiles.module';
import { AssessmentModule } from '../assessment/assessment.module';
import { ExecutionJobsModule } from '../execution-jobs/execution-jobs.module';
import { ProgressModule } from '../progress/progress.module';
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
  controllers: [SubmissionsController],
  providers: [SubmissionsService],
  exports: [SubmissionsService],
})
export class SubmissionsModule {}
