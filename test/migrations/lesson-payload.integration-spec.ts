import { DataSource } from 'typeorm';

import { Migration1798101896225 } from '@/database/migrations/1798101896225-migration';
import {
  expectViolation,
  insert as insertRow,
  migratedDataSource,
} from '../support/database';
import { migrationsBefore, migrationsThrough } from '../support/migrations';
import { seedModule } from '../support/seed';

describe('lesson payload migration', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  beforeAll(async () => {
    db = await migratedDataSource(
      migrationsThrough(Migration1798101896225),
      async (legacy) => {
        db = legacy;
        ids.module = await seedModule(legacy);
        ids.markdown = await insert(
          `INSERT INTO lessons (module_id, title, content) VALUES ($1, 'Markdown', '# Notes')`,
          [ids.module],
        );
        ids.video = await insert(
          `INSERT INTO lessons (module_id, title, content, content_type) VALUES ($1, 'Video', 'https://youtu.be/abc', 'video')`,
          [ids.module],
        );
        ids.interactive = await insert(
          `INSERT INTO lessons (module_id, title, content, content_type) VALUES ($1, 'Interactive', 'try it', 'interactive')`,
          [ids.module],
        );
      },
      migrationsBefore(Migration1798101896225),
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('turns lessons without a payload into markdown, keeping their text', async () => {
    const rows = await db.query<
      { id: string; content: string; content_type: string; payload: null }[]
    >(`SELECT id, content, content_type, payload FROM lessons ORDER BY title`);

    expect(rows).toEqual([
      {
        id: ids.interactive,
        content: 'try it',
        content_type: 'markdown',
        payload: null,
      },
      {
        id: ids.markdown,
        content: '# Notes',
        content_type: 'markdown',
        payload: null,
      },
      {
        id: ids.video,
        content: 'https://youtu.be/abc',
        content_type: 'markdown',
        payload: null,
      },
    ]);
  });

  it('requires a payload on video and interactive lessons only', async () => {
    await expectViolation(
      insert(
        `INSERT INTO lessons (module_id, title, content_type) VALUES ($1, 'No payload', 'video')`,
        [ids.module],
      ),
      '23514',
    );
    await expectViolation(
      insert(
        `INSERT INTO lessons (module_id, title, payload) VALUES ($1, 'Stray payload', '{}')`,
        [ids.module],
      ),
      '23514',
    );

    await expect(
      insert(
        `INSERT INTO lessons (module_id, title, content_type, payload) VALUES ($1, 'Embed', 'interactive', $2)`,
        [
          ids.module,
          JSON.stringify({
            kind: 'embed',
            provider: 'codepen',
            url: 'https://codepen.io/x/pen/y',
          }),
        ],
      ),
    ).resolves.toEqual(expect.any(String));
  });
});
