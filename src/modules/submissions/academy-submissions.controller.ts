import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { Permission } from '@/common/constants.common';
import { Permissions } from '@/common/decorators/permission.decorator';
import { GetLearnerSubmissionsDto } from './dto/get-learner-submissions.dto';
import { SubmissionHistoryService } from './submission-history.service';

@ApiTags('Submissions')
@Permissions(Permission.ACADEMY)
@Controller('academy/submissions')
export class AcademySubmissionsController {
  constructor(private readonly history: SubmissionHistoryService) {}

  @Get()
  findAll(@Query() query: GetLearnerSubmissionsDto) {
    return this.history.findAnyone(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.history.reviewerView(id);
  }

  @Get(':id/results/:resultId')
  findResult(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('resultId', ParseUUIDPipe) resultId: string,
  ) {
    return this.history.reviewerResult(id, resultId);
  }
}
