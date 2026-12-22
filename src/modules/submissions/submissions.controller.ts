import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import {
  ApiLearnerHeader,
  Learner,
} from '@/common/decorators/learner.decorator';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { GetSubmissionsDto } from './dto/get-submissions.dto';
import { SubmissionsService } from './submissions.service';

@ApiTags('Submissions')
@ApiLearnerHeader()
@Controller('submissions')
export class SubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Post()
  create(@Learner() learner: string, @Body() dto: CreateSubmissionDto) {
    return this.submissionsService.create(learner, dto);
  }

  @Get()
  findAll(@Learner() learner: string, @Query() query: GetSubmissionsDto) {
    return this.submissionsService.findAll(learner, query);
  }

  @Get(':id')
  findOne(@Learner() learner: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.submissionsService.findOne(learner, id);
  }
}
