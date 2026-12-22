import 'dotenv/config';

export interface DbCredentials {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

export const env = process.env.NODE_ENV ?? 'development';

const credentials = (suffix = ''): DbCredentials => ({
  host: process.env[`DB_HOST${suffix}`] ?? '127.0.0.1',
  port: Number(process.env[`DB_PORT${suffix}`] ?? 5432),
  username: process.env[`DB_USER${suffix}`] ?? 'postgres',
  password: process.env[`DB_PASS${suffix}`] ?? '',
  database: process.env[`DB_NAME${suffix}`] ?? '',
});

const environments: Record<string, DbCredentials> = {
  development: credentials('_DEV'),
  test: credentials('_TEST'),
  staging: credentials(),
  production: credentials(),
};

if (!environments[env]) {
  throw new Error(`No database configuration for NODE_ENV "${env}"`);
}

export const replica = credentials('_REPLICA');

export const settings = {
  ssl: process.env.CHECK_SSL === '1',
  replicaEnabled: process.env.ENABLE_REPLICA === '1',
  logging: process.env.DB_LOGGING === '1',
};

export default environments[env];
