import { join } from 'path';
import { DataSource, MigrationInterface } from 'typeorm';

import config, { env } from '@/database/config';

type MigrationClass = new () => MigrationInterface;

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

export async function pendingSchemaChanges(dataSource: DataSource) {
  const { upQueries } = await dataSource.driver.createSchemaBuilder().log();

  return upQueries.map((query) => query.query);
}

export async function expectViolation(
  work: Promise<unknown>,
  code: '23505' | '23514' | '23503',
) {
  await expect(work).rejects.toMatchObject({ driverError: { code } });
}
