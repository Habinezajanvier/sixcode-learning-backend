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
import { CreateLearningPathDto } from './dto/create-learning-path.dto';
import { GetLearningPathsDto } from './dto/get-learning-paths.dto';
import { UpdateLearningPathDto } from './dto/update-learning-path.dto';
import { LearningPathsService } from './learning-paths.service';

@ApiTags('Learning paths')
@Controller('learning-paths')
export class LearningPathsController {
  constructor(private readonly learningPathsService: LearningPathsService) {}

  @Permissions(Permission.ACADEMY)
  @Post()
  create(@Body() dto: CreateLearningPathDto) {
    return this.learningPathsService.create(dto);
  }

  @Get()
  findAll(@Query() query: GetLearningPathsDto) {
    return this.learningPathsService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.learningPathsService.findOne(id);
  }

  @Permissions(Permission.ACADEMY)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLearningPathDto,
  ) {
    return this.learningPathsService.update(id, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.learningPathsService.remove(id);
  }
}
