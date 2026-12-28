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
import type { AuthUser } from '@/types/auth';
import { CreateExerciseDto } from './dto/create-exercise.dto';
import {
  CreateExerciseFileDto,
  UpdateExerciseFileDto,
} from './dto/exercise-file.dto';
import {
  CreateExerciseLanguageDto,
  UpdateExerciseLanguageDto,
} from './dto/exercise-language.dto';
import { GetExercisesDto } from './dto/get-exercises.dto';
import { UpdateExerciseDto } from './dto/update-exercise.dto';
import { ExercisesService } from './exercises.service';

@ApiTags('Exercises')
@Controller('exercises')
export class ExercisesController {
  constructor(private readonly exercisesService: ExercisesService) {}

  @Permissions(Permission.ACADEMY)
  @Post()
  create(@Body() dto: CreateExerciseDto) {
    return this.exercisesService.create(dto);
  }

  @Get()
  findAll(@Query() query: GetExercisesDto, @CurrentUser() user: AuthUser) {
    return this.exercisesService.findAll(query, user);
  }

  @Get('languages')
  findLanguages(@CurrentUser() user: AuthUser) {
    return this.exercisesService.findLanguages(user);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.exercisesService.findOne(id, user);
  }

  @Get(':id/test-cases')
  findTestCases(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.exercisesService.findTestCases(id, user);
  }

  @Permissions(Permission.ACADEMY)
  @Get(':id/assessment')
  findAssessment(@Param('id', ParseUUIDPipe) id: string) {
    return this.exercisesService.findAssessment(id);
  }

  @Permissions(Permission.ACADEMY)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExerciseDto,
  ) {
    return this.exercisesService.update(id, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.exercisesService.remove(id);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/languages')
  addLanguage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateExerciseLanguageDto,
  ) {
    return this.exercisesService.addLanguage(id, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Patch(':id/languages/:languageId')
  updateLanguage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('languageId', ParseUUIDPipe) languageId: string,
    @Body() dto: UpdateExerciseLanguageDto,
  ) {
    return this.exercisesService.updateLanguage(id, languageId, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id/languages/:languageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeLanguage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('languageId', ParseUUIDPipe) languageId: string,
  ) {
    return this.exercisesService.removeLanguage(id, languageId);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/files')
  addFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateExerciseFileDto,
  ) {
    return this.exercisesService.addFile(id, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Patch(':id/files/:fileId')
  updateFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Body() dto: UpdateExerciseFileDto,
  ) {
    return this.exercisesService.updateFile(id, fileId, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id/files/:fileId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.exercisesService.removeFile(id, fileId);
  }
}
