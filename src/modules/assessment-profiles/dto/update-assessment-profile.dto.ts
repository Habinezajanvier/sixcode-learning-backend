import { PartialType } from '@nestjs/swagger';

import { CreateAssessmentProfileDto } from './create-assessment-profile.dto';

export class UpdateAssessmentProfileDto extends PartialType(
  CreateAssessmentProfileDto,
) {}
