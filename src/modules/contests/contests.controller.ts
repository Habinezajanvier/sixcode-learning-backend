import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { Permission } from '@/common/constants.common';
import { Permissions } from '@/common/decorators/permission.decorator';
import { CurrentUser } from '@/common/decorators/user.decorator';
import { PaginationDto } from '@/common/pagination.dto';
import {
  CreateContestExerciseDto,
  UpdateContestExerciseDto,
} from './dto/contest-exercise.dto';
import { CancelContestDto } from './dto/cancel-contest.dto';
import { CreateContestDto } from './dto/create-contest.dto';
import { DisqualifyParticipantDto } from './dto/disqualify-participant.dto';
import { GetLeaderboardDto } from './dto/get-leaderboard.dto';
import {
  GetContestParticipantsDto,
  GetContestsDto,
} from './dto/get-contests.dto';
import type { AuthUser } from '@/types/auth';
import { UpdateContestDto } from './dto/update-contest.dto';
import { ContestLeaderboardService } from './contest-leaderboard.service';
import { ContestsService } from './contests.service';

@ApiTags('Contests')
@Controller('contests')
export class ContestsController {
  constructor(
    private readonly contestsService: ContestsService,
    private readonly leaderboardService: ContestLeaderboardService,
  ) {}

  @Permissions(Permission.ACADEMY)
  @Post()
  create(@Body() dto: CreateContestDto) {
    return this.contestsService.create(dto);
  }

  @Get()
  findAll(@Query() query: GetContestsDto, @CurrentUser() user: AuthUser) {
    return this.contestsService.findAll(query, user);
  }

  @Get('invitations/:code')
  findByInviteCode(@Param('code') code: string) {
    return this.contestsService.findByInviteCode(code);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.contestsService.findOne(id, user);
  }

  @Permissions(Permission.ACADEMY)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContestDto,
  ) {
    return this.contestsService.update(id, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  publish(@Param('id', ParseUUIDPipe) id: string) {
    return this.contestsService.publish(id);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  unpublish(@Param('id', ParseUUIDPipe) id: string) {
    return this.contestsService.unpublish(id);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') user: string,
    @Body() dto: CancelContestDto,
  ) {
    return this.contestsService.cancel(id, user, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/invite-code')
  rotateInviteCode(@Param('id', ParseUUIDPipe) id: string) {
    return this.contestsService.rotateInviteCode(id);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.contestsService.remove(id);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/exercises')
  addExercise(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateContestExerciseDto,
  ) {
    return this.contestsService.addExercise(id, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Patch(':id/exercises/:contestExerciseId')
  updateExercise(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contestExerciseId', ParseUUIDPipe) contestExerciseId: string,
    @Body() dto: UpdateContestExerciseDto,
  ) {
    return this.contestsService.updateExercise(id, contestExerciseId, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id/exercises/:contestExerciseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeExercise(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contestExerciseId', ParseUUIDPipe) contestExerciseId: string,
  ) {
    return this.contestsService.removeExercise(id, contestExerciseId);
  }

  @Permissions(Permission.ACADEMY)
  @Get(':id/participants')
  findParticipants(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetContestParticipantsDto,
  ) {
    return this.contestsService.findParticipants(id, query);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/participants/:participantId/disqualify')
  @HttpCode(HttpStatus.OK)
  disqualify(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @CurrentUser('id') user: string,
    @Body() dto: DisqualifyParticipantDto,
  ) {
    return this.contestsService.disqualify(id, participantId, user, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/participants/:participantId/reinstate')
  @HttpCode(HttpStatus.OK)
  reinstate(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @CurrentUser('id') user: string,
  ) {
    return this.contestsService.reinstate(id, participantId, user);
  }

  @Get(':id/leaderboard')
  leaderboard(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetLeaderboardDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.leaderboardService.view(id, user, query);
  }

  @Permissions(Permission.ACADEMY)
  @Get(':id/events')
  findEvents(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationDto,
  ) {
    return this.contestsService.findEvents(id, query);
  }
}
