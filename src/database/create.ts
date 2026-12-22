import { Client } from 'pg';

import config, { settings } from './config';

async function createDatabase() {
  const client = new Client({
    host: config.host,
    port: config.port,
    user: config.username,
    password: config.password,
    database: 'postgres',
    ssl: settings.ssl ? { rejectUnauthorized: false } : false,
  });

  await client.connect();

  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [config.database],
    );

    if (rowCount) {
      process.stdout.write(`Database "${config.database}" already exists\n`);
      return;
    }

    await client.query(`CREATE DATABASE "${config.database}"`);
    process.stdout.write(`Database "${config.database}" created\n`);
  } finally {
    await client.end();
  }
}

createDatabase().catch((error: unknown) => {
  process.stderr.write(`Could not create database: ${String(error)}\n`);
  process.exit(1);
});
