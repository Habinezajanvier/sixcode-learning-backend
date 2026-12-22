import { DataSource } from 'typeorm';

import config, { DbCredentials, replica, settings } from './config';
import { DbLogger } from '../utils/db-logger';
import { logger } from '../utils/logger';

const connectionOptions = () =>
  settings.replicaEnabled
    ? { replication: { master: config, slaves: [replica] } }
    : config;

const describe = ({ host, port, database }: DbCredentials) =>
  `${host}:${port}/${database}`;

export class DbConnection {
  private static _instance: DbConnection;
  private static readonly dataSource = new DataSource({
    type: 'postgres',
    ...connectionOptions(),
    ssl: settings.ssl ? { rejectUnauthorized: false } : false,
    logger: new DbLogger(settings.logging),
    maxQueryExecutionTime: 2000,
    synchronize: false,
    migrationsRun: false,
    entities: [__dirname + '/models/*.models{.js,.ts}'],
    migrations: [__dirname + '/migrations/*{.js,.ts}'],
  });

  private constructor() {}

  static get instance(): DbConnection {
    if (!this._instance) this._instance = new DbConnection();

    return this._instance;
  }

  static get connection(): DataSource {
    return this.dataSource;
  }

  initializeDb = async () => {
    if (DbConnection.dataSource.isInitialized) return;

    try {
      await DbConnection.dataSource.initialize();

      const target = settings.replicaEnabled
        ? `${describe(config)} (replica ${describe(replica)})`
        : describe(config);

      logger.info(`db-connection ${target}`);
    } catch (error) {
      logger.error(error, { context: 'db-connection' });
      process.exit(1);
    }
  };

  disconnectDb = async () => {
    try {
      await DbConnection.dataSource.destroy();
    } catch (error) {
      logger.error(error, { context: 'db-disconnection' });
    }
  };
}

const dbConnection = DbConnection.connection;

export default dbConnection;
