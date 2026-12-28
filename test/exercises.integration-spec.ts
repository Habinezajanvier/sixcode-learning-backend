import 'reflect-metadata';

import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DataSource } from 'typeorm';

import { Permission, Role } from '@/common/constants.common';
import {
  ExerciseProgressFilter,
  ExerciseSort,
  GetExercisesDto,
} from '@/modules/exercises/dto/get-exercises.dto';
import { ExercisesService } from '@/modules/exercises/exercises.service';
import type { AuthUser } from '@/types/auth';
import { insert as insertRow, latestDataSource } from './support/database';
import { exercisesService } from './support/services';

const user = (id: string, permissions: string[] = []): AuthUser => ({
  id,
  name: id,
  email: `${id}@example.test`,
  role: Role.USER,
  avatarSeed: id,
  avatarUrl: null,
  permissions,
});

const learner = user('learner-a');
const otherLearner = user('learner-b');
const staff = user('staff', [Permission.ACADEMY]);

const query = (plain: Record<string, unknown> = {}) => {
  const dto = plainToInstance(GetExercisesDto, plain);
  const errors = validateSync(dto, { whitelist: true });
  if (errors.length) throw new Error(JSON.stringify(errors));
  return dto;
};

describe('exercise list', () => {
  let db: DataSource;
  let service: ExercisesService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const titles = async (user: AuthUser, plain: Record<string, unknown>) =>
    (await service.findAll(query(plain), user)).items.map((item) => item.title);

  beforeAll(async () => {
    db = await latestDataSource();
    service = exercisesService(db);

    ids.pathB = await insert(
      `INSERT INTO learning_paths (title, difficulty) VALUES ('B path', 'beginner')`,
    );
    ids.pathA = await insert(
      `INSERT INTO learning_paths (title, difficulty) VALUES ('A path', 'beginner')`,
    );
    ids.courseA2 = await insert(
      `INSERT INTO courses (learning_path_id, title, position) VALUES ($1, 'A2', 2)`,
      [ids.pathA],
    );
    ids.courseA1 = await insert(
      `INSERT INTO courses (learning_path_id, title, position) VALUES ($1, 'A1', 1)`,
      [ids.pathA],
    );
    ids.courseB1 = await insert(
      `INSERT INTO courses (learning_path_id, title, position) VALUES ($1, 'B1', 1)`,
      [ids.pathB],
    );
    ids.moduleA1 = await insert(
      `INSERT INTO modules (course_id, title) VALUES ($1, 'A1 module')`,
      [ids.courseA1],
    );
    ids.moduleA2 = await insert(
      `INSERT INTO modules (course_id, title) VALUES ($1, 'A2 module')`,
      [ids.courseA2],
    );
    ids.moduleB1 = await insert(
      `INSERT INTO modules (course_id, title) VALUES ($1, 'B1 module')`,
      [ids.courseB1],
    );

    const profile = (name: string, language: string, version: string | null) =>
      insert(
        `INSERT INTO execution_profiles (name, runtime_type, provider, language, language_version, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
         VALUES ($1, 'container', 'judge0', $2, $3, 'batch', 2000, 10000, 256, 1000)`,
        [name, language, version],
      );
    ids.python311 = await profile('Python 3.11', 'python', '3.11');
    ids.python312 = await profile('Python 3.12', 'Python', '3.12');
    ids.javascript = await profile('Node', 'javascript', null);

    const exercise = (
      moduleId: string,
      title: string,
      position: number,
      status = 'published',
    ) =>
      insert(
        `INSERT INTO exercises (module_id, title, difficulty, status, position) VALUES ($1, $2, 'beginner', $3, $4)`,
        [moduleId, title, status, position],
      );
    // Inserted out of curriculum order on purpose.
    ids.b1 = await exercise(ids.moduleB1, 'B1-1', 1);
    ids.a2 = await exercise(ids.moduleA2, 'A2-1', 1);
    ids.a1Second = await exercise(ids.moduleA1, 'A1-2', 2);
    ids.a1First = await exercise(ids.moduleA1, 'A1-1', 1);
    ids.draft = await exercise(ids.moduleA1, 'Draft', 3, 'draft');

    const language = (
      exerciseId: string,
      profileId: string,
      isDefault: boolean,
    ) =>
      insert(
        `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, $3)`,
        [exerciseId, profileId, isDefault],
      );
    await language(ids.a1First, ids.python311, true);
    await language(ids.a1First, ids.javascript, false);
    await language(ids.a1Second, ids.python312, true);
    await language(ids.a2, ids.javascript, true);
    await language(ids.draft, ids.python311, true);

    await insert(
      `INSERT INTO exercise_progress (learner_reference, exercise_id, status, attempts, best_score)
       VALUES ('learner-a', $1, 'passed', 2, 100), ('learner-a', $2, 'attempted', 1, 40),
              ('learner-b', $3, 'passed', 1, 100)`,
      [ids.a1First, ids.a1Second, ids.a2],
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('languages', () => {
    it('includes each exercise language with its profile name', async () => {
      const { items } = await service.findAll(
        query({ sort: ExerciseSort.CURRICULUM }),
        learner,
      );
      const first = items.find((item) => item.id === ids.a1First);

      expect(first?.languages).toEqual([
        expect.objectContaining({
          executionProfileId: ids.python311,
          language: 'python',
          languageVersion: '3.11',
          isDefault: true,
        }),
        expect.objectContaining({
          executionProfileId: ids.javascript,
          language: 'javascript',
          languageVersion: null,
          isDefault: false,
        }),
      ]);
      expect(items.find((item) => item.id === ids.b1)?.languages).toEqual([]);
    });

    it('filters by language name, ignoring case, before paging', async () => {
      const page = await service.findAll(
        query({ language: 'PYTHON', limit: 1 }),
        learner,
      );

      expect(page.meta.total).toBe(2);
      expect(
        await titles(learner, { language: 'python', sort: 'curriculum' }),
      ).toEqual(['A1-1', 'A1-2']);
    });

    it('accepts several languages', async () => {
      expect(
        await titles(learner, {
          language: 'python, javascript',
          sort: 'curriculum',
        }),
      ).toEqual(['A1-1', 'A1-2', 'A2-1']);
      expect(
        await titles(learner, {
          language: ['python', 'javascript'],
          sort: 'curriculum',
        }),
      ).toEqual(['A1-1', 'A1-2', 'A2-1']);
    });

    it('lists the languages of visible exercises only', async () => {
      await expect(service.findLanguages(learner)).resolves.toEqual([
        { language: 'javascript', exerciseCount: 2 },
        { language: 'python', exerciseCount: 2 },
      ]);
      await expect(service.findLanguages(staff)).resolves.toEqual([
        { language: 'javascript', exerciseCount: 2 },
        { language: 'python', exerciseCount: 3 },
      ]);
    });
  });

  describe('progress', () => {
    it("includes only the caller's own progress", async () => {
      const { items } = await service.findAll(query(), learner);
      const byId = new Map(items.map((item) => [item.id, item.progress]));

      expect(byId.get(ids.a1First)).toEqual({
        status: 'passed',
        attempts: 2,
        bestScore: 100,
      });
      expect(byId.get(ids.a1Second)).toMatchObject({ status: 'attempted' });
      expect(byId.get(ids.a2)).toBeNull();
    });

    it.each([
      [ExerciseProgressFilter.PASSED, ['A1-1']],
      [ExerciseProgressFilter.ATTEMPTED, ['A1-2']],
      [ExerciseProgressFilter.NOT_STARTED, ['A2-1', 'B1-1']],
    ])(
      'filters %s exercises with correct totals',
      async (progress, expected) => {
        const page = await service.findAll(
          query({ progress, sort: 'curriculum' }),
          learner,
        );

        expect(page.items.map((item) => item.title)).toEqual(expected);
        expect(page.meta.total).toBe(expected.length);
      },
    );

    it('uses the other learner progress for the other learner', async () => {
      expect(await titles(otherLearner, { progress: 'passed' })).toEqual([
        'A2-1',
      ]);
    });
  });

  describe('curriculum', () => {
    it('includes the module, course and learning path', async () => {
      const { items } = await service.findAll(query(), learner);

      expect(items.find((item) => item.id === ids.a2)?.module).toMatchObject({
        id: ids.moduleA2,
        title: 'A2 module',
        course: {
          id: ids.courseA2,
          title: 'A2',
          position: 2,
          learningPath: { id: ids.pathA, title: 'A path' },
        },
      });
    });

    it('filters by course and learning path', async () => {
      expect(
        await titles(learner, { courseId: ids.courseA1, sort: 'curriculum' }),
      ).toEqual(['A1-1', 'A1-2']);
      expect(
        await titles(learner, {
          learningPathId: ids.pathA,
          sort: 'curriculum',
        }),
      ).toEqual(['A1-1', 'A1-2', 'A2-1']);
    });

    it('orders by path, course, module and exercise position across pages', async () => {
      const pages = await Promise.all(
        [1, 2].map((page) =>
          titles(learner, { sort: 'curriculum', limit: 2, page }),
        ),
      );

      expect(pages).toEqual([
        ['A1-1', 'A1-2'],
        ['A2-1', 'B1-1'],
      ]);
    });

    it('still hides unpublished exercises from learners', async () => {
      expect(await titles(learner, { sort: 'curriculum' })).not.toContain(
        'Draft',
      );
      expect(await titles(staff, { sort: 'curriculum' })).toContain('Draft');
    });
  });
});
