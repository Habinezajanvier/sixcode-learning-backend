import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Not, Repository } from 'typeorm';

import { PaginationDto } from '@/common/pagination.dto';
import {
  AssessmentProfileEntity,
  AssessmentProfileVersionEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import { ExerciseEntity } from '@/database/models/exercises.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import {
  assessmentRulesErrors,
  buildAssessmentSnapshot,
  profileRules,
  resolveAssessmentRules,
  snapshotChecksum,
  testCaseErrors,
  weightErrors,
} from './assessment-rules';
import { CreateAssessmentProfileDto } from './dto/create-assessment-profile.dto';
import { GetAssessmentProfilesDto } from './dto/get-assessment-profiles.dto';
import { ReorderTestCasesDto } from './dto/reorder-test-cases.dto';
import { CreateTestCaseDto, UpdateTestCaseDto } from './dto/test-case.dto';
import { UpdateAssessmentProfileDto } from './dto/update-assessment-profile.dto';

@Injectable()
export class AssessmentProfilesService {
  constructor(
    @InjectRepository(AssessmentProfileEntity)
    private readonly profileRepo: Repository<AssessmentProfileEntity>,

    @InjectRepository(TestCaseEntity)
    private readonly testCaseRepo: Repository<TestCaseEntity>,

    @InjectRepository(AssessmentProfileVersionEntity)
    private readonly versionRepo: Repository<AssessmentProfileVersionEntity>,

    @InjectRepository(ExerciseEntity)
    private readonly exerciseRepo: Repository<ExerciseEntity>,
  ) {}

  async create(dto: CreateAssessmentProfileDto) {
    const profile = this.profileRepo.create(dto);

    this.assertValid(assessmentRulesErrors(profileRules(profile)));

    return this.profileRepo.save(profile);
  }

  findAll(query: GetAssessmentProfilesDto) {
    const qb = this.profileRepo.createQueryBuilder('profile');

    if (query.assessmentType) {
      qb.andWhere('profile.assessmentType = :assessmentType', {
        assessmentType: query.assessmentType,
      });
    }
    if (query.gradingStrategy) {
      qb.andWhere('profile.gradingStrategy = :gradingStrategy', {
        gradingStrategy: query.gradingStrategy,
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

  update(id: string, dto: UpdateAssessmentProfileDto) {
    return this.withLockedProfile(id, async (manager, locked) => {
      const profile = this.profileRepo.merge(locked, dto);
      const rules = profileRules(profile);
      const errors = assessmentRulesErrors(rules);

      if (!errors.length) {
        const [testCases, exercises] = await Promise.all([
          manager.findBy(TestCaseEntity, { assessmentProfileId: id }),
          manager.find(ExerciseEntity, {
            select: { id: true, title: true, assessmentOverrides: true },
            where: { assessmentProfileId: id },
            order: { title: 'ASC' },
          }),
        ]);
        const enabled = testCases.filter((testCase) => testCase.isEnabled);

        errors.push(
          ...(enabled.length > profile.maxTestCases
            ? [
                `maxTestCases cannot be lower than the ${enabled.length} enabled test cases`,
              ]
            : []),
          ...weightErrors(profile.weightedTestCases, testCases),
          ...testCases.flatMap((testCase) =>
            testCaseErrors(testCase, profile.assessmentType).map(
              (error) => `Test case "${testCase.title}": ${error}`,
            ),
          ),
          ...exercises.flatMap((exercise) =>
            assessmentRulesErrors(
              resolveAssessmentRules(rules, exercise.assessmentOverrides ?? {}),
            ).map((error) => `Exercise "${exercise.title}": ${error}`),
          ),
        );
      }

      this.assertValid(errors);

      return manager.save(profile);
    });
  }

  async remove(id: string) {
    const profile = await this.findById(id);
    const [exercises, assessed] = await Promise.all([
      this.exerciseRepo.countBy({ assessmentProfileId: id }),
      this.versionRepo.existsBy({ assessmentProfileId: id }),
    ]);

    if (exercises) {
      throw new ConflictException(
        `The assessment profile is used by ${exercises} exercise${exercises === 1 ? '' : 's'}`,
      );
    }
    if (assessed) {
      throw new ConflictException(
        'Submissions were assessed with this assessment profile, so it is kept for their history',
      );
    }

    await this.profileRepo.remove(profile);
  }

  addTestCase(assessmentProfileId: string, dto: CreateTestCaseDto) {
    return this.withLockedProfile(assessmentProfileId, (manager, profile) =>
      this.saveTestCase(
        manager,
        profile,
        manager.create(TestCaseEntity, {
          isEnabled: true,
          weight: 1,
          ...dto,
          assessmentProfileId,
        }),
      ),
    );
  }

  updateTestCase(
    assessmentProfileId: string,
    testCaseId: string,
    dto: UpdateTestCaseDto,
  ) {
    return this.withLockedProfile(
      assessmentProfileId,
      async (manager, profile) =>
        this.saveTestCase(
          manager,
          profile,
          this.testCaseRepo.merge(
            await this.findTestCase(manager, assessmentProfileId, testCaseId),
            dto,
          ),
        ),
    );
  }

  reorderTestCases(assessmentProfileId: string, dto: ReorderTestCasesDto) {
    return this.withLockedProfile(assessmentProfileId, async (manager) => {
      const existing = await manager.find(TestCaseEntity, {
        select: { id: true },
        where: { assessmentProfileId },
      });
      const ids = new Set(existing.map((testCase) => testCase.id));
      const requested = new Set(dto.testCaseIds);

      if (
        requested.size !== dto.testCaseIds.length ||
        requested.size !== ids.size ||
        dto.testCaseIds.some((id) => !ids.has(id))
      ) {
        throw new BadRequestException(
          'testCaseIds must list every test case of the profile exactly once',
        );
      }

      for (const [position, id] of dto.testCaseIds.entries()) {
        await manager.update(TestCaseEntity, { id }, { position });
      }

      return manager.find(TestCaseEntity, {
        where: { assessmentProfileId },
        order: { position: 'ASC' },
      });
    });
  }

  async removeTestCase(assessmentProfileId: string, testCaseId: string) {
    await this.withLockedProfile(
      assessmentProfileId,
      async (manager, profile) => {
        const testCase = await this.findTestCase(
          manager,
          assessmentProfileId,
          testCaseId,
        );

        this.assertValid(
          weightErrors(
            profile.weightedTestCases,
            await this.otherTestCases(manager, assessmentProfileId, testCaseId),
          ),
        );

        await manager.remove(testCase);
      },
    );
  }

  async findVersions(assessmentProfileId: string, query: PaginationDto) {
    await this.findById(assessmentProfileId);

    const qb = this.versionRepo
      .createQueryBuilder('version')
      .select([
        'version.id',
        'version.version',
        'version.checksum',
        'version.createdAt',
      ])
      .where('version.assessmentProfileId = :assessmentProfileId', {
        assessmentProfileId,
      });

    return paginate(qb, query, 'version');
  }

  findVersion(assessmentProfileId: string, version: number) {
    return findOneOrFail(
      this.versionRepo,
      { where: { assessmentProfileId, version } },
      'Assessment profile version',
    );
  }

  async currentVersion(manager: EntityManager, assessmentProfileId: string) {
    const unchanged = await this.unchangedVersion(manager, assessmentProfileId);

    if (unchanged.version) return unchanged.version;

    const profile = await manager.findOne(AssessmentProfileEntity, {
      where: { id: assessmentProfileId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!profile) throw new NotFoundException('Assessment profile not found');

    const { version, latest, snapshot, checksum } = await this.unchangedVersion(
      manager,
      assessmentProfileId,
    );

    if (version) return version;

    return manager.save(
      manager.create(AssessmentProfileVersionEntity, {
        assessmentProfileId,
        version: (latest?.version ?? 0) + 1,
        checksum,
        snapshot,
      }),
    );
  }

  findById(id: string) {
    return findOneOrFail(
      this.profileRepo,
      { where: { id } },
      'Assessment profile',
    );
  }

  private async unchangedVersion(
    manager: EntityManager,
    assessmentProfileId: string,
  ) {
    const profile = await manager.findOneBy(AssessmentProfileEntity, {
      id: assessmentProfileId,
    });

    if (!profile) throw new NotFoundException('Assessment profile not found');

    const testCases = await manager.findBy(TestCaseEntity, {
      assessmentProfileId,
    });
    const snapshot = buildAssessmentSnapshot(profile, testCases);
    const checksum = snapshotChecksum(snapshot);
    const latest = await manager.findOne(AssessmentProfileVersionEntity, {
      where: { assessmentProfileId },
      order: { version: 'DESC' },
    });

    return {
      version: latest?.checksum === checksum ? latest : null,
      latest,
      snapshot,
      checksum,
    };
  }

  private withLockedProfile<T>(
    assessmentProfileId: string,
    work: (
      manager: EntityManager,
      profile: AssessmentProfileEntity,
    ) => Promise<T>,
  ) {
    return this.profileRepo.manager.transaction(async (manager) => {
      const profile = await manager.findOne(AssessmentProfileEntity, {
        where: { id: assessmentProfileId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!profile) throw new NotFoundException('Assessment profile not found');

      return work(manager, profile);
    });
  }

  private async saveTestCase(
    manager: EntityManager,
    profile: AssessmentProfileEntity,
    testCase: TestCaseEntity,
  ) {
    const others = await this.otherTestCases(manager, profile.id, testCase.id);
    const enabled =
      others.filter((other) => other.isEnabled).length +
      (testCase.isEnabled ? 1 : 0);

    this.assertValid([
      ...testCaseErrors(testCase, profile.assessmentType),
      ...weightErrors(profile.weightedTestCases, [...others, testCase]),
      ...(testCase.isEnabled && enabled > profile.maxTestCases
        ? [
            `This assessment profile allows at most ${profile.maxTestCases} enabled test cases`,
          ]
        : []),
    ]);

    return manager.save(testCase);
  }

  private otherTestCases(
    manager: EntityManager,
    assessmentProfileId: string,
    excludedId?: string,
  ) {
    return manager.find(TestCaseEntity, {
      select: { id: true, isEnabled: true, weight: true },
      where: {
        assessmentProfileId,
        ...(excludedId && { id: Not(excludedId) }),
      },
    });
  }

  private findTestCase(
    manager: EntityManager,
    assessmentProfileId: string,
    id: string,
  ) {
    return findOneOrFail(
      manager.getRepository(TestCaseEntity),
      { where: { id, assessmentProfileId } },
      'Test case',
    );
  }

  private assertValid(errors: string[]) {
    if (errors.length) throw new BadRequestException(errors);
  }
}
