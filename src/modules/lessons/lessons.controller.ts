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
import { ApiExtraModels, ApiTags } from '@nestjs/swagger';

import { Permission } from '@/common/constants.common';
import { Permissions } from '@/common/decorators/permission.decorator';
import { CurrentUser } from '@/common/decorators/user.decorator';
import type { AuthUser } from '@/types/auth';
import { CreateLessonDto } from './dto/create-lesson.dto';
import { GetLessonsDto } from './dto/get-lessons.dto';
import {
  EmbedInteractivePayloadDto,
  ExerciseInteractivePayloadDto,
  ExternalVideoSourceDto,
  FileVideoSourceDto,
  VideoPayloadDto,
} from './dto/lesson-payload.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';
import { LessonsService } from './lessons.service';

@ApiTags('Lessons')
@ApiExtraModels(
  VideoPayloadDto,
  ExternalVideoSourceDto,
  FileVideoSourceDto,
  ExerciseInteractivePayloadDto,
  EmbedInteractivePayloadDto,
)
@Controller('lessons')
export class LessonsController {
  constructor(private readonly lessonsService: LessonsService) {}

  @Permissions(Permission.ACADEMY)
  @Post()
  create(@Body() dto: CreateLessonDto, @CurrentUser() requester: AuthUser) {
    return this.lessonsService.create(dto, requester);
  }

  @Get()
  findAll(@Query() query: GetLessonsDto) {
    return this.lessonsService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.lessonsService.findById(id);
  }

  @Permissions(Permission.ACADEMY)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLessonDto,
    @CurrentUser() requester: AuthUser,
  ) {
    return this.lessonsService.update(id, dto, requester);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() requester: AuthUser,
  ) {
    return this.lessonsService.remove(id, requester);
  }
}
