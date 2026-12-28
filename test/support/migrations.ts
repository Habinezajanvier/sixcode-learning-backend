import { MigrationInterface } from 'typeorm';

import { Migration1797917328772 } from '@/database/migrations/1797917328772-migration';
import { Migration1797934124024 } from '@/database/migrations/1797934124024-migration';
import { Migration1797936401400 } from '@/database/migrations/1797936401400-migration';
import { Migration1797938044123 } from '@/database/migrations/1797938044123-migration';
import { Migration1797938328914 } from '@/database/migrations/1797938328914-migration';
import { Migration1797939186916 } from '@/database/migrations/1797939186916-migration';
import { Migration1797939842113 } from '@/database/migrations/1797939842113-migration';
import { Migration1798005625661 } from '@/database/migrations/1798005625661-migration';
import { Migration1798007855889 } from '@/database/migrations/1798007855889-migration';
import { Migration1798093416278 } from '@/database/migrations/1798093416278-migration';
import { Migration1798101896225 } from '@/database/migrations/1798101896225-migration';
import { Migration1798166459416 } from '@/database/migrations/1798166459416-migration';
import { Migration1798168869523 } from '@/database/migrations/1798168869523-migration';
import { Migration1798170316949 } from '@/database/migrations/1798170316949-migration';
import { Migration1798171380534 } from '@/database/migrations/1798171380534-migration';
import { Migration1798175433949 } from '@/database/migrations/1798175433949-migration';
import { Migration1798440302192 } from '@/database/migrations/1798440302192-migration';

export type MigrationClass = new () => MigrationInterface;

export const migrations: MigrationClass[] = [
  Migration1797917328772,
  Migration1797934124024,
  Migration1797936401400,
  Migration1797938044123,
  Migration1797938328914,
  Migration1797939186916,
  Migration1797939842113,
  Migration1798005625661,
  Migration1798007855889,
  Migration1798093416278,
  Migration1798101896225,
  Migration1798166459416,
  Migration1798168869523,
  Migration1798170316949,
  Migration1798171380534,
  Migration1798175433949,
  Migration1798440302192,
];

export function migrationsBefore(target: MigrationClass) {
  return migrations.slice(0, migrations.indexOf(target));
}

export function migrationsThrough(target: MigrationClass) {
  return migrations.slice(0, migrations.indexOf(target) + 1);
}
