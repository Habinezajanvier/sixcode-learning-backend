import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AssessmentProfileEntity,
  AssessmentProfileVersionEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import { AssessmentProfilesController } from './assessment-profiles.controller';
import { AssessmentProfilesService } from './assessment-profiles.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AssessmentProfileEntity,
      AssessmentProfileVersionEntity,
      TestCaseEntity,
    ]),
  ],
  controllers: [AssessmentProfilesController],
  providers: [AssessmentProfilesService],
  exports: [AssessmentProfilesService],
})
export class AssessmentProfilesModule {}
