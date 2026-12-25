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
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '@/common/decorators/user.decorator';
import { EnrollDto } from './dto/enroll.dto';
import { GetProgressDto } from './dto/get-progress.dto';
import { UpdateLessonProgressDto } from './dto/update-lesson-progress.dto';
import { ProgressService } from './progress.service';

@ApiTags('Progress')
@Controller('progress')
export class ProgressController {
  constructor(private readonly progressService: ProgressService) {}

  @Post('enrollments')
  enroll(@CurrentUser('id') learner: string, @Body() dto: EnrollDto) {
    return this.progressService.enroll(learner, dto.learningPathId);
  }

  @Get('enrollments')
  findEnrollments(@CurrentUser('id') learner: string) {
    return this.progressService.findEnrollments(learner);
  }

  @Delete('enrollments/:learningPathId')
  @HttpCode(HttpStatus.NO_CONTENT)
  drop(
    @CurrentUser('id') learner: string,
    @Param('learningPathId', ParseUUIDPipe) learningPathId: string,
  ) {
    return this.progressService.drop(learner, learningPathId);
  }

  @Get('learning-paths/:learningPathId')
  learningPathProgress(
    @CurrentUser('id') learner: string,
    @Param('learningPathId', ParseUUIDPipe) learningPathId: string,
  ) {
    return this.progressService.learningPathProgress(learner, learningPathId);
  }

  @Get('courses/:courseId')
  courseProgress(
    @CurrentUser('id') learner: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.progressService.courseProgress(learner, courseId);
  }

  @Get('lessons')
  findLessonProgress(
    @CurrentUser('id') learner: string,
    @Query() query: GetProgressDto,
  ) {
    return this.progressService.findLessonProgress(learner, query);
  }

  @Put('lessons/:lessonId')
  updateLessonProgress(
    @CurrentUser('id') learner: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: UpdateLessonProgressDto,
  ) {
    return this.progressService.updateLessonProgress(
      learner,
      lessonId,
      dto.status,
    );
  }

  @Get('exercises')
  findExerciseProgress(
    @CurrentUser('id') learner: string,
    @Query() query: GetProgressDto,
  ) {
    return this.progressService.findExerciseProgress(learner, query);
  }

  @Get('exercises/:exerciseId')
  exerciseProgress(
    @CurrentUser('id') learner: string,
    @Param('exerciseId', ParseUUIDPipe) exerciseId: string,
  ) {
    return this.progressService.exerciseProgress(learner, exerciseId);
  }
}
