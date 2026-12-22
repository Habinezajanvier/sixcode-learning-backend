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
import { CreateExecutionProfileDto } from './dto/create-execution-profile.dto';
import { GetExecutionProfilesDto } from './dto/get-execution-profiles.dto';
import { UpdateExecutionProfileDto } from './dto/update-execution-profile.dto';
import { ExecutionProfilesService } from './execution-profiles.service';

@ApiTags('Execution profiles')
@Permissions(Permission.ACADEMY)
@Controller('execution-profiles')
export class ExecutionProfilesController {
  constructor(
    private readonly executionProfilesService: ExecutionProfilesService,
  ) {}

  @Post()
  create(@Body() dto: CreateExecutionProfileDto) {
    return this.executionProfilesService.create(dto);
  }

  @Get()
  findAll(@Query() query: GetExecutionProfilesDto) {
    return this.executionProfilesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.executionProfilesService.findById(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExecutionProfileDto,
  ) {
    return this.executionProfilesService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.executionProfilesService.remove(id);
  }
}
