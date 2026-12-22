import type { Logger, ObjectLiteral } from 'typeorm';

import { logger } from './logger';

type QueryParameters = unknown[] | ObjectLiteral;

export class DbLogger implements Logger {
  constructor(private readonly logQueries = false) {}

  logQuery(query: string, parameters?: QueryParameters) {
    if (this.logQueries) logger.write('query', { query, parameters });
  }

  logQueryError(
    error: string | Error,
    query: string,
    parameters?: QueryParameters,
  ) {
    logger.error(error, { query, parameters });
  }

  logQuerySlow(time: number, query: string, parameters?: QueryParameters) {
    logger.warn('Slow query', { durationMs: time, query, parameters });
  }

  logSchemaBuild(message: string) {
    if (this.logQueries) logger.info(message);
  }

  logMigration(message: string) {
    logger.write('migration', { message });
  }

  log(level: 'log' | 'info' | 'warn', message: unknown) {
    if (level === 'warn') logger.warn(String(message));
    else logger.info(String(message));
  }
}
