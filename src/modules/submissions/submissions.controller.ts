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

import { CurrentUser } from '@/common/decorators/user.decorator';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { GetSubmissionsDto } from './dto/get-submissions.dto';
import { SubmissionsService } from './submissions.service';

@ApiTags('Submissions')
@Controller('submissions')
export class SubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Post()
  create(@CurrentUser('id') learner: string, @Body() dto: CreateSubmissionDto) {
    return this.submissionsService.create(learner, dto);
  }

  @Get()
  findAll(
    @CurrentUser('id') learner: string,
    @Query() query: GetSubmissionsDto,
  ) {
    return this.submissionsService.findAll(learner, query);
  }

  @Get(':id')
  findOne(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.submissionsService.findOne(learner, id);
  }
}
