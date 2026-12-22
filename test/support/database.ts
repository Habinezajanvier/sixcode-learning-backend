import { join } from 'path';
import { DataSource } from 'typeorm';

import config, { env } from '@/database/config';
import { MigrationClass, migrations as allMigrations } from './migrations';

export function testDataSource(migrations: MigrationClass[]) {
  if (env !== 'test') {
    throw new Error('Integration tests must run with NODE_ENV=test');
  }

  return new DataSource({
    type: 'postgres',
    ...config,
    entities: [join(__dirname, '../../src/database/models/*.models.ts')],
    migrations,
    migrationsTransactionMode: 'each',
  });
}

export async function resetSchema(dataSource: DataSource) {
  await dataSource.query('DROP SCHEMA public CASCADE');
  await dataSource.query('CREATE SCHEMA public');
  await dataSource.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
}

export async function migratedDataSource(
  migrations: MigrationClass[],
  seed?: (db: DataSource) => Promise<void>,
  previous: MigrationClass[] = [],
) {
  const legacy = testDataSource(previous);
  await legacy.initialize();
  await resetSchema(legacy);
  await legacy.runMigrations();
  await seed?.(legacy);
  await legacy.destroy();

  const db = testDataSource(migrations);
  await db.initialize();
  await db.runMigrations();

  return db;
}

export function latestDataSource() {
  return migratedDataSource(allMigrations);
}

export async function pendingSchemaChanges(dataSource: DataSource) {
  const { upQueries } = await dataSource.driver.createSchemaBuilder().log();

  return upQueries.map((query) => query.query);
}

export async function insert(
  db: DataSource,
  sql: string,
  params: unknown[] = [],
) {
  const [row] = await db.query<{ id: string }[]>(`${sql} RETURNING id`, params);

  return row.id;
}

export async function expectViolation(
  work: Promise<unknown>,
  code: '23502' | '23503' | '23505' | '23514',
) {
  await expect(work).rejects.toMatchObject({ driverError: { code } });
}
