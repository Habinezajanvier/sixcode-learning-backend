import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  AssessmentType,
  ComparisonMode,
  GradingStrategy,
} from '@/common/constants.common';
import { AssessmentProfilesService } from '@/modules/assessment-profiles/assessment-profiles.service';
import { ExercisesService } from '@/modules/exercises/exercises.service';
import { insert as insertRow, latestDataSource } from './support/database';
import { seedModule } from './support/seed';
import {
  assessmentProfilesService,
  exercisesService,
} from './support/services';

const trimmed = { mode: ComparisonMode.TRIMMED, caseSensitive: true };
const structural = { mode: ComparisonMode.STRUCTURAL, caseSensitive: true };

describe('assessment profile management', () => {
  let db: DataSource;
  let profiles: AssessmentProfilesService;
  let exercises: ExercisesService;
  let moduleId: string;

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const messages = (error: unknown) =>
    (error as BadRequestException).getResponse() as { message: string[] };

  const createProfile = (name: string) =>
    profiles.create({
      name,
      assessmentType: AssessmentType.OUTPUT_MATCH,
      comparison: trimmed,
    });

  const createExercise = (
    title: string,
    assessmentProfileId: string,
    assessmentOverrides = {},
  ) =>
    exercises.create({
      moduleId,
      title,
      difficulty: 'beginner',
      assessmentProfileId,
      assessmentOverrides,
    } as never);

  beforeAll(async () => {
    db = await latestDataSource();
    profiles = assessmentProfilesService(db);
    exercises = exercisesService(db);
    moduleId = await seedModule(db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('create', () => {
    it('applies the defaults', async () => {
      await expect(createProfile('Defaults')).resolves.toMatchObject({
        gradingStrategy: GradingStrategy.PARTIAL,
        passingPercentage: 100,
        weightedTestCases: false,
        stopOnFirstFailure: false,
        requiresManualReview: false,
        timeout: 60000,
      });
    });

    it('refuses rules that do not fit together', async () => {
      const error = await profiles
        .create({
          name: 'Broken',
          assessmentType: AssessmentType.FUNCTION,
          gradingStrategy: GradingStrategy.MANUAL,
          comparison: trimmed,
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      expect(messages(error).message).toEqual([
        'comparison must be structural for function assessments',
        'Manual grading requires manual review',
      ]);
    });

    it('only accepts assessments without an evaluator for manual grading', async () => {
      await expect(
        profiles.create({
          name: 'Custom automatic',
          assessmentType: AssessmentType.CUSTOM,
          comparison: trimmed,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        profiles.create({
          name: 'Custom reviewed',
          assessmentType: AssessmentType.CUSTOM,
          gradingStrategy: GradingStrategy.MANUAL,
          requiresManualReview: true,
          comparison: trimmed,
        }),
      ).resolves.toMatchObject({ assessmentType: AssessmentType.CUSTOM });
    });

    it('refuses a duplicate name', async () => {
      await createProfile('Unique');

      await expect(createProfile('Unique')).rejects.toMatchObject({
        driverError: expect.objectContaining({ code: '23505' }),
      });
    });
  });

  describe('update', () => {
    it('refuses a change that breaks an exercise using the profile', async () => {
      const profile = await createProfile('Shared');
      await createExercise('Trimmed echo', profile.id, {
        comparison: {
          mode: ComparisonMode.WHITESPACE_INSENSITIVE,
          caseSensitive: false,
        },
      });
      await createExercise('Plain echo', profile.id);

      const error = await profiles
        .update(profile.id, {
          assessmentType: AssessmentType.FUNCTION,
          comparison: structural,
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      expect(messages(error).message).toEqual([
        'Exercise "Trimmed echo": comparison must be structural for function assessments',
      ]);
      await expect(profiles.findById(profile.id)).resolves.toMatchObject({
        assessmentType: AssessmentType.OUTPUT_MATCH,
      });
    });

    it('refuses manual grading while an exercise turns manual review off', async () => {
      const profile = await createProfile('Reviewed later');
      await createExercise('Auto only', profile.id, {
        requiresManualReview: false,
      });

      await expect(
        profiles.update(profile.id, {
          gradingStrategy: GradingStrategy.MANUAL,
          requiresManualReview: true,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses a change that breaks its test cases', async () => {
      const profile = await createProfile('With tests');
      await profiles.addTestCase(profile.id, {
        title: 'Echo',
        testType: 'output',
        input: 'hi',
        expectedOutput: 'hi',
      } as never);

      const error = await profiles
        .update(profile.id, {
          assessmentType: AssessmentType.FUNCTION,
          comparison: structural,
        })
        .catch((e: unknown) => e);

      expect(messages(error).message).toEqual(
        expect.arrayContaining([
          'Test case "Echo": invocation is required for function assessments',
        ]),
      );
    });

    it('saves a change every exercise still accepts', async () => {
      const profile = await createProfile('Tunable');
      await createExercise('Tuned', profile.id, { passingPercentage: 50 });

      await expect(
        profiles.update(profile.id, { passingPercentage: 80 }),
      ).resolves.toMatchObject({ passingPercentage: 80 });
    });
  });

  describe('remove', () => {
    it('refuses while exercises use the profile', async () => {
      const profile = await createProfile('In use');
      await createExercise('User', profile.id);

      await expect(profiles.remove(profile.id)).rejects.toThrow(
        new ConflictException('The assessment profile is used by 1 exercise'),
      );
    });

    it('refuses once submissions were assessed with it', async () => {
      const profile = await createProfile('Assessed');
      await db.transaction((manager) =>
        profiles.currentVersion(manager, profile.id),
      );

      await expect(profiles.remove(profile.id)).rejects.toThrow(
        new ConflictException(
          'Submissions were assessed with this assessment profile, so it is kept for their history',
        ),
      );
    });

    it('deletes an unused profile and its test cases', async () => {
      const profile = await createProfile('Unused');
      await profiles.addTestCase(profile.id, {
        title: 'Echo',
        testType: 'output',
        expectedOutput: 'hi',
      } as never);

      await profiles.remove(profile.id);

      await expect(
        db.query(`SELECT 1 FROM test_cases WHERE assessment_profile_id = $1`, [
          profile.id,
        ]),
      ).resolves.toEqual([]);
    });
  });

  describe('effective exercise assessment', () => {
    it('applies the exercise overrides to the profile rules', async () => {
      const profile = await createProfile('Effective');
      const exercise = await createExercise('Overridden', profile.id, {
        passingPercentage: 40,
        stopOnFirstFailure: true,
      });

      await expect(exercises.findAssessment(exercise.id)).resolves.toEqual({
        assessmentProfile: { id: profile.id, name: 'Effective' },
        overrides: { passingPercentage: 40, stopOnFirstFailure: true },
        settings: expect.objectContaining({
          assessmentType: AssessmentType.OUTPUT_MATCH,
          gradingStrategy: GradingStrategy.PARTIAL,
          passingPercentage: 40,
          stopOnFirstFailure: true,
          comparison: trimmed,
          maxScore: exercise.maxScore,
        }),
      });
    });

    it('reports an exercise without an assessment profile', async () => {
      const id = await insert(
        `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Unassessed', 'beginner')`,
        [moduleId],
      );

      await expect(exercises.findAssessment(id)).resolves.toEqual({
        assessmentProfile: null,
        overrides: {},
        settings: null,
      });
    });
  });
});
