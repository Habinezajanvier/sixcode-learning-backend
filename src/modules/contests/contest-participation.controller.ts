import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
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
import { PaginationDto } from '@/common/pagination.dto';
import { ContestParticipationService } from './contest-participation.service';
import { CreateContestSubmissionDto } from './dto/create-contest-submission.dto';

@ApiTags('Contest participation')
@ApiLearnerHeader()
@Controller('contests/:id')
export class ContestParticipationController {
  constructor(
    private readonly participationService: ContestParticipationService,
  ) {}

  @Post('registration')
  register(@Learner() learner: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.participationService.register(learner, id);
  }

  @Delete('registration')
  @HttpCode(HttpStatus.NO_CONTENT)
  withdraw(@Learner() learner: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.participationService.withdraw(learner, id);
  }

  @Post('submissions')
  submit(
    @Learner() learner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateContestSubmissionDto,
  ) {
    return this.participationService.submit(learner, id, dto);
  }

  @Get('submissions')
  findSubmissions(
    @Learner() learner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationDto,
  ) {
    return this.participationService.findSubmissions(learner, id, query);
  }
}
