import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ManualReviewEntity } from '@/database/models/grading.models';
import { AssessmentModule } from '../assessment/assessment.module';
import { SubmissionLifecycleModule } from '../submission-lifecycle/submission-lifecycle.module';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([ManualReviewEntity]),
    AssessmentModule,
    SubmissionLifecycleModule,
  ],
  controllers: [ReviewsController],
  providers: [ReviewsService],
})
export class GradingModule {}
