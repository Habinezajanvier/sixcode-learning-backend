import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  AssessmentType,
  ComparisonMode,
  Permission,
  Role,
  TestType,
} from '@/common/constants.common';
import { AssessmentProfilesService } from '@/modules/assessment-profiles/assessment-profiles.service';
import { ExercisesService } from '@/modules/exercises/exercises.service';
import type { AuthUser } from '@/types/auth';
import { insert as insertRow, latestDataSource } from './support/database';
import { seedModule } from './support/seed';
import {
  assessmentProfilesService,
  exercisesService,
} from './support/services';

function user(id: string, permissions: string[] = []): AuthUser {
  return {
    id,
    name: id,
    email: `${id}@example.com`,
    role: Role.USER,
    avatarSeed: id,
    avatarUrl: null,
    permissions,
  };
}

const learner = user('learner');
const academy = user('academy', [Permission.ACADEMY]);

describe('test case management', () => {
  let db: DataSource;
  let profiles: AssessmentProfilesService;
  let exercises: ExercisesService;
  let moduleId: string;
  let profileCount = 0;

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const createProfile = () =>
    profiles.create({
      name: `Profile ${++profileCount}`,
      assessmentType: AssessmentType.OUTPUT_MATCH,
      comparison: { mode: ComparisonMode.TRIMMED, caseSensitive: true },
    });

  const addTest = (
    profileId: string,
    title: string,
    fields: Record<string, unknown> = {},
  ) =>
    profiles.addTestCase(profileId, {
      title,
      testType: TestType.OUTPUT,
      input: `${title} in`,
      expectedOutput: `${title} out`,
      ...fields,
    });

  const exercise = (
    profileId: string,
    status = 'published',
    visibility = 'public',
  ) =>
    insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, visibility, assessment_profile_id)
       VALUES ($1, 'Exercise', 'beginner', $2, $3, $4)`,
      [moduleId, status, visibility, profileId],
    );

  beforeAll(async () => {
    db = await latestDataSource();
    profiles = assessmentProfilesService(db);
    exercises = exercisesService(db);
    moduleId = await seedModule(db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('test types', () => {
    it('refuses a test type the assessment does not run', async () => {
      const profile = await createProfile();

      const error = await addTest(profile.id, 'Unit', {
        testType: TestType.UNIT,
      }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({
        message: ['testType must be output for output_match assessments'],
      });
    });
  });

  describe('weights', () => {
    const message =
      'A weighted profile needs at least one enabled test case with a positive weight';

    const weightedProfile = async () => {
      const profile = await createProfile();
      return profiles.update(profile.id, { weightedTestCases: true });
    };

    it('refuses a change that leaves no enabled test case with weight', async () => {
      const profile = await weightedProfile();
      const scored = await addTest(profile.id, 'Scored', { weight: 2 });
      const free = await addTest(profile.id, 'Free', { weight: 0 });

      await expect(
        addTest(profile.id, 'Free', { weight: 0 }),
      ).resolves.toBeDefined();
      await expect(
        profiles.updateTestCase(profile.id, scored.id, { isEnabled: false }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        profiles.updateTestCase(profile.id, scored.id, { weight: 0 }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        profiles.removeTestCase(profile.id, scored.id),
      ).rejects.toThrow(BadRequestException);
      await expect(
        profiles.removeTestCase(profile.id, free.id),
      ).resolves.toBeUndefined();
    });

    it('refuses a first test case without weight', async () => {
      const profile = await weightedProfile();

      const error = await addTest(profile.id, 'Free', { weight: 0 }).catch(
        (e: unknown) => e,
      );

      expect((error as BadRequestException).getResponse()).toMatchObject({
        message: [message],
      });
    });

    it('refuses turning weighting on while every test case weighs 0', async () => {
      const profile = await createProfile();
      await addTest(profile.id, 'Free', { weight: 0 });

      await expect(
        profiles.update(profile.id, { weightedTestCases: true }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('reordering', () => {
    it('sets every position in the given order', async () => {
      const profile = await createProfile();
      const a = await addTest(profile.id, 'A', { position: 0 });
      const b = await addTest(profile.id, 'B', { position: 1 });
      const c = await addTest(profile.id, 'C', { position: 2 });

      const ordered = await profiles.reorderTestCases(profile.id, {
        testCaseIds: [c.id, a.id, b.id],
      });

      expect(ordered.map((test) => [test.title, test.position])).toEqual([
        ['C', 0],
        ['A', 1],
        ['B', 2],
      ]);
    });

    it.each([
      ['a missing test case', (ids: string[]) => ids.slice(1)],
      ['a repeated test case', (ids: string[]) => [...ids, ids[0]]],
      [
        'a test case of another profile',
        (ids: string[]) => [
          ...ids.slice(1),
          '00000000-0000-4000-8000-000000000000',
        ],
      ],
    ])('refuses %s and changes nothing', async (_case, change) => {
      const profile = await createProfile();
      const a = await addTest(profile.id, 'A', { position: 0 });
      const b = await addTest(profile.id, 'B', { position: 1 });

      await expect(
        profiles.reorderTestCases(profile.id, {
          testCaseIds: change([b.id, a.id]),
        }),
      ).rejects.toThrow(
        'testCaseIds must list every test case of the profile exactly once',
      );
      const current = await profiles.findOne(profile.id);
      expect(current.testCases.map((test) => test.title)).toEqual(['A', 'B']);
    });

    it('refuses an unknown profile', async () => {
      await expect(
        profiles.reorderTestCases('00000000-0000-4000-8000-000000000000', {
          testCaseIds: ['00000000-0000-4000-8000-000000000001'],
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('starts a new assessment version', async () => {
      const profile = await createProfile();
      const a = await addTest(profile.id, 'A', { position: 0 });
      const b = await addTest(profile.id, 'B', { position: 1 });
      const version = () =>
        db.transaction((manager) =>
          profiles.currentVersion(manager, profile.id),
        );

      const before = await version();
      await profiles.reorderTestCases(profile.id, {
        testCaseIds: [b.id, a.id],
      });
      const after = await version();

      expect(after.version).toBe(before.version + 1);
      expect(after.snapshot.testCases.map((test) => test.title)).toEqual([
        'B',
        'A',
      ]);
    });
  });

  describe('learner view', () => {
    it('shows visible test cases and only counts the hidden ones', async () => {
      const profile = await createProfile();
      await addTest(profile.id, 'Visible', { position: 0, weight: 2 });
      await addTest(profile.id, 'Hidden', { position: 1, isHidden: true });
      await addTest(profile.id, 'Disabled', { position: 2, isEnabled: false });
      const id = await exercise(profile.id);

      const view = await exercises.findTestCases(id, learner);

      expect(view).toEqual({
        testCases: [
          expect.objectContaining({
            title: 'Visible',
            input: 'Visible in',
            expectedOutput: 'Visible out',
            weight: 2,
          }),
        ],
        hiddenCount: 1,
      });
      expect(JSON.stringify(view)).not.toContain('Hidden');
    });

    it.each([
      ['a draft exercise', 'draft', 'public'],
      ['a contest-only exercise', 'published', 'contest_only'],
    ])('hides %s from learners', async (_case, status, visibility) => {
      const profile = await createProfile();
      await addTest(profile.id, 'Visible');
      const id = await exercise(profile.id, status, visibility);

      await expect(exercises.findTestCases(id, learner)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(exercises.findTestCases(id, academy)).resolves.toMatchObject(
        {
          hiddenCount: 0,
        },
      );
    });

    it('reports no test cases for an exercise without a profile', async () => {
      const id = await insert(
        `INSERT INTO exercises (module_id, title, difficulty, status) VALUES ($1, 'Bare', 'beginner', 'published')`,
        [moduleId],
      );

      await expect(exercises.findTestCases(id, learner)).resolves.toEqual({
        testCases: [],
        hiddenCount: 0,
      });
    });
  });

  describe('limit', () => {
    const limitError = new BadRequestException([
      'This assessment profile allows at most 2 enabled test cases',
    ]);

    const limitedProfile = () =>
      profiles.create({
        name: `Profile ${++profileCount}`,
        assessmentType: AssessmentType.OUTPUT_MATCH,
        comparison: { mode: ComparisonMode.TRIMMED, caseSensitive: true },
        maxTestCases: 2,
      });

    it('defaults to 100 enabled test cases', async () => {
      await expect(createProfile()).resolves.toMatchObject({
        maxTestCases: 100,
      });
    });

    it('refuses more enabled test cases than the profile allows', async () => {
      const profile = await limitedProfile();
      await addTest(profile.id, 'one');
      await addTest(profile.id, 'two');

      await expect(addTest(profile.id, 'three')).rejects.toThrow(limitError);
      const disabled = await addTest(profile.id, 'disabled', {
        isEnabled: false,
      });
      await expect(
        profiles.updateTestCase(profile.id, disabled.id, { isEnabled: true }),
      ).rejects.toThrow(limitError);

      await profiles.update(profile.id, { maxTestCases: 3 });
      await expect(
        profiles.updateTestCase(profile.id, disabled.id, { isEnabled: true }),
      ).resolves.toMatchObject({ isEnabled: true });
    });

    it('cannot be lowered below the enabled test cases', async () => {
      const profile = await limitedProfile();
      await addTest(profile.id, 'one');
      await addTest(profile.id, 'two');

      await expect(
        profiles.update(profile.id, { maxTestCases: 1 }),
      ).rejects.toThrow(
        new BadRequestException([
          'maxTestCases cannot be lower than the 2 enabled test cases',
        ]),
      );
    });

    it('holds under concurrent additions', async () => {
      const profile = await limitedProfile();
      await addTest(profile.id, 'one');

      const outcomes = await Promise.allSettled([
        addTest(profile.id, 'two'),
        addTest(profile.id, 'three'),
        addTest(profile.id, 'four'),
      ]);

      expect(
        outcomes.filter((outcome) => outcome.status === 'fulfilled'),
      ).toHaveLength(1);
      await expect(
        profiles.findOne(profile.id).then((found) => found.testCases.length),
      ).resolves.toBe(2);
    });
  });
});
