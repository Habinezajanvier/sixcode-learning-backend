import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AssessmentProfileEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import { AssessmentProfilesController } from './assessment-profiles.controller';
import { AssessmentProfilesService } from './assessment-profiles.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AssessmentProfileEntity, TestCaseEntity]),
  ],
  controllers: [AssessmentProfilesController],
  providers: [AssessmentProfilesService],
  exports: [AssessmentProfilesService],
})
export class AssessmentProfilesModule {}
