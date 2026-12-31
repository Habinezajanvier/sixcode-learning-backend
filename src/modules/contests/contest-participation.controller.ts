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
import { ApiHeader, ApiTags } from '@nestjs/swagger';

import { IdempotencyKey } from '@/common/decorators/idempotency-key.decorator';
import { RateLimit } from '@/common/decorators/rate-limit.decorator';
import { CurrentUser } from '@/common/decorators/user.decorator';
import type { AuthUser } from '@/types/auth';
import { ContestParticipationService } from './contest-participation.service';
import { CreateContestSubmissionDto } from './dto/create-contest-submission.dto';
import { GetContestSubmissionsDto } from './dto/get-contest-submissions.dto';
import { RegisterContestDto } from './dto/register-contest.dto';

@ApiTags('Contest participation')
@Controller('contests/:id')
export class ContestParticipationController {
  constructor(
    private readonly participationService: ContestParticipationService,
  ) {}

  @Post('registration')
  @RateLimit('registration')
  register(
    @CurrentUser() learner: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterContestDto,
  ) {
    return this.participationService.register(learner, id, dto.inviteCode);
  }

  @Get('registration')
  registration(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.participationService.registration(learner, id);
  }

  @Delete('registration')
  @HttpCode(HttpStatus.NO_CONTENT)
  withdraw(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.participationService.withdraw(learner, id);
  }

  @Get('exercises/:contestExerciseId')
  findExercise(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contestExerciseId', ParseUUIDPipe) contestExerciseId: string,
  ) {
    return this.participationService.findExercise(
      learner,
      id,
      contestExerciseId,
    );
  }

  @Post('submissions')
  @RateLimit('submissions')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Repeating a request with the same key returns the original submission',
  })
  submit(
    @CurrentUser() learner: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateContestSubmissionDto,
    @IdempotencyKey() idempotencyKey?: string,
  ) {
    return this.participationService.submit(learner, id, dto, idempotencyKey);
  }

  @Get('submissions')
  findSubmissions(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetContestSubmissionsDto,
  ) {
    return this.participationService.findSubmissions(learner, id, query);
  }

  @Get('submissions/:contestSubmissionId')
  findSubmission(
    @CurrentUser('id') learner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contestSubmissionId', ParseUUIDPipe) contestSubmissionId: string,
  ) {
    return this.participationService.findSubmission(
      learner,
      id,
      contestSubmissionId,
    );
  }
}
