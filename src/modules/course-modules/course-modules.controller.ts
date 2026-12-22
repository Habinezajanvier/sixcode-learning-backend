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
import { CourseModulesService } from './course-modules.service';
import { CreateModuleDto } from './dto/create-module.dto';
import { GetModulesDto } from './dto/get-modules.dto';
import { UpdateModuleDto } from './dto/update-module.dto';

@ApiTags('Modules')
@Controller('modules')
export class CourseModulesController {
  constructor(private readonly courseModulesService: CourseModulesService) {}

  @Permissions(Permission.ACADEMY)
  @Post()
  create(@Body() dto: CreateModuleDto) {
    return this.courseModulesService.create(dto);
  }

  @Get()
  findAll(@Query() query: GetModulesDto) {
    return this.courseModulesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.courseModulesService.findOne(id);
  }

  @Permissions(Permission.ACADEMY)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateModuleDto) {
    return this.courseModulesService.update(id, dto);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.courseModulesService.remove(id);
  }
}
