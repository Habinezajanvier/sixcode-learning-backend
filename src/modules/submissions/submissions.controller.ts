import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';

import { IdempotencyKey } from '@/common/decorators/idempotency-key.decorator';
import { RateLimit } from '@/common/decorators/rate-limit.decorator';
import { CurrentUser } from '@/common/decorators/user.decorator';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { GetSubmissionsDto } from './dto/get-submissions.dto';
import { SubmissionHistoryService } from './submission-history.service';
import { SubmissionsService } from './submissions.service';

@ApiTags('Submissions')
@Controller('submissions')
export class SubmissionsController {
  constructor(
    private readonly submissionsService: SubmissionsService,
    private readonly history: SubmissionHistoryService,
  ) {}

  @Post()
  @RateLimit('submissions')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Repeating a request with the same key returns the original submission',
  })
  create(
    @CurrentUser('id') learner: string,
    @Body() dto: CreateSubmissionDto,
    @IdempotencyKey() idempotencyKey?: string,
  ) {
    return this.submissionsService.create(learner, dto, idempotencyKey);
  }

  @Get()
  findAll(
    @CurrentUser('id') learner: string,
    @Query() query: GetSubmissionsDto,
  ) {
    return this.history.findAll(learner, query);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.submissionsService.cancel(learner, id);
  }

  @Get(':id')
  findOne(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.history.findOne(learner, id);
  }

  @Get(':id/results')
  findResults(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.history.results(learner, id);
  }

  @Get(':id/results/:resultId')
  findResult(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('resultId', ParseUUIDPipe) resultId: string,
  ) {
    return this.history.result(learner, id, resultId);
  }
}
