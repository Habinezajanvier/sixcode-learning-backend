import type { QueryRunner } from 'typeorm';

export async function assertTablesEmpty(
  queryRunner: QueryRunner,
  tables: string[],
) {
  for (const table of tables) {
    const [{ found }] = (await queryRunner.query(
      `SELECT EXISTS (SELECT 1 FROM "${table}") AS "found"`,
    )) as { found: boolean }[];

    if (found) {
      throw new Error(
        `This migration reshapes "${table}" and needs it to be empty`,
      );
    }
  }
}

export async function assertNoRowsMatch(
  queryRunner: QueryRunner,
  table: string,
  condition: string,
  reason: string,
) {
  const [{ found }] = (await queryRunner.query(
    `SELECT EXISTS (SELECT 1 FROM "${table}" WHERE ${condition}) AS "found"`,
  )) as { found: boolean }[];

  if (found) throw new Error(`"${table}" has rows that ${reason}`);
}
