import { DataSource } from 'typeorm';

import { migratedDataSource, pendingSchemaChanges } from './support/database';
import { migrations } from './support/migrations';

describe('database schema', () => {
  let db: DataSource;

  beforeAll(async () => {
    db = await migratedDataSource(migrations);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('matches the entities after every migration has run', async () => {
    expect(await pendingSchemaChanges(db)).toEqual([]);
  });

  it('reverts every migration and applies them again', async () => {
    for (let index = 0; index < migrations.length; index++) {
      await db.undoLastMigration();
    }

    const [{ count }] = await db.query<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM migrations`,
    );
    expect(count).toBe(0);

    await db.runMigrations();

    expect(await pendingSchemaChanges(db)).toEqual([]);
  });
});
