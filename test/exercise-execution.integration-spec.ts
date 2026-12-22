import { DataSource } from 'typeorm';

import { Migration1797917328772 } from '@/database/migrations/1797917328772-migration';
import { Migration1797934124024 } from '@/database/migrations/1797934124024-migration';
import { Migration1797936401400 } from '@/database/migrations/1797936401400-migration';
import {
  expectViolation,
  pendingSchemaChanges,
  resetSchema,
  testDataSource,
} from './support/database';

const previous = [Migration1797917328772, Migration1797934124024];
const all = [...previous, Migration1797936401400];

describe('exercise and execution schema', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  const insert = async (sql: string, params: unknown[] = []) => {
    const [row] = await db.query<{ id: string }[]>(
      `${sql} RETURNING id`,
      params,
    );
    return row.id;
  };

  beforeAll(async () => {
    const legacy = testDataSource(previous);
    await legacy.initialize();
    await resetSchema(legacy);
    await legacy.runMigrations();
    db = legacy;

    const pathId = await insert(
      `INSERT INTO learning_paths (title, difficulty) VALUES ('Path', 'beginner')`,
    );
    const courseId = await insert(
      `INSERT INTO courses (learning_path_id, title) VALUES ($1, 'Course')`,
      [pathId],
    );
    ids.module = await insert(
      `INSERT INTO modules (course_id, title) VALUES ($1, 'Module')`,
      [courseId],
    );
    ids.python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, technology, execution_mode, timeout, memory_limit, cpu_limit)
       VALUES ('Python', 'container', 'python', 'batch', 5000, 256, 1000)`,
    );
    ids.web = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, technology, execution_mode, timeout, memory_limit, cpu_limit)
       VALUES ('Web', 'browser', 'javascript', 'interactive', 3000, 128, 500)`,
    );
    ids.withProfile = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, execution_profile_id)
       VALUES ($1, 'With profile', 'beginner', $2)`,
      [ids.module, ids.python],
    );
    ids.withoutProfile = await insert(
      `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Without profile', 'beginner')`,
      [ids.module],
    );
    await insert(
      `INSERT INTO exercise_files (exercise_id, file_path, is_entry_point) VALUES ($1, 'main.py', true)`,
      [ids.withProfile],
    );
    await legacy.destroy();

    db = testDataSource(all);
    await db.initialize();
    await db.runMigrations();
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('migrating existing data', () => {
    it('renames technology to language and fills provider and time limit', async () => {
      const profiles = await db.query<Record<string, unknown>[]>(
        `SELECT name, language, provider, time_limit, timeout FROM execution_profiles ORDER BY name`,
      );

      expect(profiles).toEqual([
        {
          name: 'Python',
          language: 'python',
          provider: 'judge0',
          time_limit: 5000,
          timeout: 5000,
        },
        {
          name: 'Web',
          language: 'javascript',
          provider: 'browser',
          time_limit: 3000,
          timeout: 3000,
        },
      ]);
    });

    it('moves each exercise profile into a default exercise language', async () => {
      const languages = await db.query<Record<string, unknown>[]>(
        `SELECT exercise_id, execution_profile_id, is_default FROM exercise_languages`,
      );

      expect(languages).toEqual([
        {
          exercise_id: ids.withProfile,
          execution_profile_id: ids.python,
          is_default: true,
        },
      ]);
    });

    it('keeps existing files as shared files', async () => {
      const files = await db.query<Record<string, unknown>[]>(
        `SELECT file_path, exercise_language_id, is_required FROM exercise_files`,
      );

      expect(files).toEqual([
        {
          file_path: 'main.py',
          exercise_language_id: null,
          is_required: false,
        },
      ]);
    });

    it('leaves the schema in sync with the entities', async () => {
      expect(await pendingSchemaChanges(db)).toEqual([]);
    });
  });

  describe('constraints', () => {
    let languageId: string;

    beforeAll(async () => {
      ids.node = await insert(
        `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
         VALUES ('Node', 'container', 'judge0', 'javascript', '93', 'batch', 2000, 5000, 256, 1000)`,
      );
      languageId = await insert(
        `INSERT INTO exercise_languages (exercise_id, execution_profile_id) VALUES ($1, $2)`,
        [ids.withProfile, ids.node],
      );
    });

    it('allows one default language per exercise', async () => {
      await expectViolation(
        db.query(
          `UPDATE exercise_languages SET is_default = true WHERE id = $1`,
          [languageId],
        ),
        '23505',
      );
    });

    it('allows each execution profile once per exercise', async () => {
      await expectViolation(
        db.query(
          `INSERT INTO exercise_languages (exercise_id, execution_profile_id) VALUES ($1, $2)`,
          [ids.withProfile, ids.node],
        ),
        '23505',
      );
    });

    it('keeps an execution profile that an exercise language uses', async () => {
      await expectViolation(
        db.query(`DELETE FROM execution_profiles WHERE id = $1`, [ids.node]),
        '23503',
      );
    });

    it('lets a language file share a path with a shared file, once per language', async () => {
      await insert(
        `INSERT INTO exercise_files (exercise_id, exercise_language_id, file_path, is_entry_point) VALUES ($1, $2, 'main.py', true)`,
        [ids.withProfile, languageId],
      );

      await expectViolation(
        db.query(
          `INSERT INTO exercise_files (exercise_id, exercise_language_id, file_path) VALUES ($1, $2, 'main.py')`,
          [ids.withProfile, languageId],
        ),
        '23505',
      );
      await expectViolation(
        db.query(
          `INSERT INTO exercise_files (exercise_id, file_path) VALUES ($1, 'main.py')`,
          [ids.withProfile],
        ),
        '23505',
      );
    });

    it('allows one entry point per language and one shared entry point', async () => {
      await expectViolation(
        db.query(
          `INSERT INTO exercise_files (exercise_id, exercise_language_id, file_path, is_entry_point) VALUES ($1, $2, 'index.js', true)`,
          [ids.withProfile, languageId],
        ),
        '23505',
      );
      await expectViolation(
        db.query(
          `INSERT INTO exercise_files (exercise_id, file_path, is_entry_point) VALUES ($1, 'other.py', true)`,
          [ids.withProfile],
        ),
        '23505',
      );
    });

    it.each([
      ['a time limit above the timeout', `time_limit = 6000`],
      ['a browser runtime on judge0', `runtime_type = 'browser'`],
      ['an unknown provider', `provider = 'docker'`],
      ['an unknown network policy', `network_access = 'open'`],
      ['zero memory', `memory_limit = 0`],
      ['a zero output limit', `max_output_size = 0`],
      ['too many retries', `max_retries = 11`],
    ])('rejects an execution profile with %s', async (_, assignment) => {
      await expectViolation(
        db.query(`UPDATE execution_profiles SET ${assignment} WHERE id = $1`, [
          ids.node,
        ]),
        '23514',
      );
    });

    it.each([
      ['a zero maximum score', `max_score = 0`],
      ['a zero time limit', `time_limit = 0`],
      ['a negative memory limit', `memory_limit = -1`],
    ])('rejects an exercise with %s', async (_, assignment) => {
      await expectViolation(
        db.query(`UPDATE exercises SET ${assignment} WHERE id = $1`, [
          ids.withProfile,
        ]),
        '23514',
      );
    });

    it('removes language files with their language', async () => {
      await db.query(`DELETE FROM exercise_languages WHERE id = $1`, [
        languageId,
      ]);

      const [{ count }] = await db.query<{ count: number }[]>(
        `SELECT count(*)::int AS count FROM exercise_files WHERE exercise_language_id = $1`,
        [languageId],
      );

      expect(count).toBe(0);
    });
  });

  describe('reverting', () => {
    it('restores the previous schema from the default language', async () => {
      const otherLanguage = await insert(
        `INSERT INTO exercise_languages (exercise_id, execution_profile_id) VALUES ($1, $2)`,
        [ids.withProfile, ids.node],
      );
      await insert(
        `INSERT INTO exercise_files (exercise_id, exercise_language_id, file_path) VALUES ($1, $2, 'index.js')`,
        [ids.withProfile, otherLanguage],
      );

      await db.undoLastMigration();

      const exercises = await db.query<Record<string, unknown>[]>(
        `SELECT id, execution_profile_id FROM exercises ORDER BY title`,
      );
      const files = await db.query<Record<string, unknown>[]>(
        `SELECT file_path FROM exercise_files`,
      );
      const [profile] = await db.query<Record<string, unknown>[]>(
        `SELECT technology FROM execution_profiles WHERE id = $1`,
        [ids.python],
      );

      expect(exercises).toEqual([
        { id: ids.withProfile, execution_profile_id: ids.python },
        { id: ids.withoutProfile, execution_profile_id: null },
      ]);
      expect(files).toEqual([{ file_path: 'main.py' }]);
      expect(profile).toEqual({ technology: 'python' });
    });

    it('migrates up again after reverting', async () => {
      await db.runMigrations();

      expect(await pendingSchemaChanges(db)).toEqual([]);
    });
  });
});
