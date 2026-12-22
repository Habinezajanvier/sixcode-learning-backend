import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  AssessmentProfileEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { CreateAssessmentProfileDto } from './dto/create-assessment-profile.dto';
import { GetAssessmentProfilesDto } from './dto/get-assessment-profiles.dto';
import { CreateTestCaseDto, UpdateTestCaseDto } from './dto/test-case.dto';
import { UpdateAssessmentProfileDto } from './dto/update-assessment-profile.dto';

@Injectable()
export class AssessmentProfilesService {
  constructor(
    @InjectRepository(AssessmentProfileEntity)
    private readonly profileRepo: Repository<AssessmentProfileEntity>,

    @InjectRepository(TestCaseEntity)
    private readonly testCaseRepo: Repository<TestCaseEntity>,
  ) {}

  create(dto: CreateAssessmentProfileDto) {
    return this.profileRepo.save(this.profileRepo.create(dto));
  }

  findAll(query: GetAssessmentProfilesDto) {
    const qb = this.profileRepo.createQueryBuilder('profile');

    if (query.assessmentType) {
      qb.andWhere('profile.assessmentType = :assessmentType', {
        assessmentType: query.assessmentType,
      });
    }
    if (query.search) {
      qb.andWhere('profile.name ILIKE :search', {
        search: `%${query.search}%`,
      });
    }

    return paginate(qb, query);
  }

  findOne(id: string) {
    return findOneOrFail(
      this.profileRepo,
      {
        where: { id },
        relations: { testCases: true },
        order: { testCases: { position: 'ASC', createdAt: 'ASC' } },
      },
      'Assessment profile',
    );
  }

  async update(id: string, dto: UpdateAssessmentProfileDto) {
    const profile = await this.findById(id);

    return this.profileRepo.save(this.profileRepo.merge(profile, dto));
  }

  async remove(id: string) {
    const profile = await this.findById(id);

    await this.profileRepo.remove(profile);
  }

  async addTestCase(assessmentProfileId: string, dto: CreateTestCaseDto) {
    await this.findById(assessmentProfileId);

    return this.testCaseRepo.save(
      this.testCaseRepo.create({ ...dto, assessmentProfileId }),
    );
  }

  async updateTestCase(
    assessmentProfileId: string,
    testCaseId: string,
    dto: UpdateTestCaseDto,
  ) {
    const testCase = await this.findTestCase(assessmentProfileId, testCaseId);

    return this.testCaseRepo.save(this.testCaseRepo.merge(testCase, dto));
  }

  async removeTestCase(assessmentProfileId: string, testCaseId: string) {
    const testCase = await this.findTestCase(assessmentProfileId, testCaseId);

    await this.testCaseRepo.remove(testCase);
  }

  findById(id: string) {
    return findOneOrFail(
      this.profileRepo,
      { where: { id } },
      'Assessment profile',
    );
  }

  private findTestCase(assessmentProfileId: string, id: string) {
    return findOneOrFail(
      this.testCaseRepo,
      { where: { id, assessmentProfileId } },
      'Test case',
    );
  }
}
