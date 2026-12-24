import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { Permission } from '@/common/constants.common';
import { Permissions } from '@/common/decorators/permission.decorator';
import { PaginationDto } from '@/common/pagination.dto';
import { AssessmentProfilesService } from './assessment-profiles.service';
import { CreateAssessmentProfileDto } from './dto/create-assessment-profile.dto';
import { GetAssessmentProfilesDto } from './dto/get-assessment-profiles.dto';
import { ReorderTestCasesDto } from './dto/reorder-test-cases.dto';
import { CreateTestCaseDto, UpdateTestCaseDto } from './dto/test-case.dto';
import { UpdateAssessmentProfileDto } from './dto/update-assessment-profile.dto';

@ApiTags('Assessment profiles')
@Permissions(Permission.ACADEMY)
@Controller('assessment-profiles')
export class AssessmentProfilesController {
  constructor(
    private readonly assessmentProfilesService: AssessmentProfilesService,
  ) {}

  @Post()
  create(@Body() dto: CreateAssessmentProfileDto) {
    return this.assessmentProfilesService.create(dto);
  }

  @Get()
  findAll(@Query() query: GetAssessmentProfilesDto) {
    return this.assessmentProfilesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.assessmentProfilesService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAssessmentProfileDto,
  ) {
    return this.assessmentProfilesService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.assessmentProfilesService.remove(id);
  }

  @Get(':id/versions')
  findVersions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationDto,
  ) {
    return this.assessmentProfilesService.findVersions(id, query);
  }

  @Get(':id/versions/:version')
  findVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.assessmentProfilesService.findVersion(id, version);
  }

  @Post(':id/test-cases')
  addTestCase(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateTestCaseDto,
  ) {
    return this.assessmentProfilesService.addTestCase(id, dto);
  }

  @Put(':id/test-cases/order')
  reorderTestCases(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReorderTestCasesDto,
  ) {
    return this.assessmentProfilesService.reorderTestCases(id, dto);
  }

  @Patch(':id/test-cases/:testCaseId')
  updateTestCase(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('testCaseId', ParseUUIDPipe) testCaseId: string,
    @Body() dto: UpdateTestCaseDto,
  ) {
    return this.assessmentProfilesService.updateTestCase(id, testCaseId, dto);
  }

  @Delete(':id/test-cases/:testCaseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeTestCase(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('testCaseId', ParseUUIDPipe) testCaseId: string,
  ) {
    return this.assessmentProfilesService.removeTestCase(id, testCaseId);
  }
}
