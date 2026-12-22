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

import { PaginationDto } from '@/common/pagination.dto';
import {
  CreateContestExerciseDto,
  UpdateContestExerciseDto,
} from './dto/contest-exercise.dto';
import { CreateContestDto } from './dto/create-contest.dto';
import {
  GetContestParticipantsDto,
  GetContestsDto,
} from './dto/get-contests.dto';
import { UpdateContestDto } from './dto/update-contest.dto';
import { ContestsService } from './contests.service';

@ApiTags('Contests')
@Controller('contests')
export class ContestsController {
  constructor(private readonly contestsService: ContestsService) {}

  @Post()
  create(@Body() dto: CreateContestDto) {
    return this.contestsService.create(dto);
  }

  @Get()
  findAll(@Query() query: GetContestsDto) {
    return this.contestsService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.contestsService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContestDto,
  ) {
    return this.contestsService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.contestsService.remove(id);
  }

  @Post(':id/exercises')
  addExercise(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateContestExerciseDto,
  ) {
    return this.contestsService.addExercise(id, dto);
  }

  @Patch(':id/exercises/:contestExerciseId')
  updateExercise(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contestExerciseId', ParseUUIDPipe) contestExerciseId: string,
    @Body() dto: UpdateContestExerciseDto,
  ) {
    return this.contestsService.updateExercise(id, contestExerciseId, dto);
  }

  @Delete(':id/exercises/:contestExerciseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeExercise(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contestExerciseId', ParseUUIDPipe) contestExerciseId: string,
  ) {
    return this.contestsService.removeExercise(id, contestExerciseId);
  }

  @Get(':id/participants')
  findParticipants(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetContestParticipantsDto,
  ) {
    return this.contestsService.findParticipants(id, query);
  }

  @Get(':id/leaderboard')
  leaderboard(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationDto,
  ) {
    return this.contestsService.leaderboard(id, query);
  }

  @Get(':id/events')
  findEvents(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationDto,
  ) {
    return this.contestsService.findEvents(id, query);
  }
}
