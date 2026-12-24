import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';

type LogLevel = 'info' | 'warn' | 'error' | 'request' | 'query' | 'migration';

const SECRET_QUERY_PARAMS = /([?&](?:signature)=)[^&#]*/gi;

/** A URL fit for the logs: signed links are credentials until they expire. */
export function redactUrl(url: string): string {
  return url.replace(SECRET_QUERY_PARAMS, '$1REDACTED');
}

class AppLogger {
  private readonly directory = path.resolve('logs');
  private stream?: fs.WriteStream;
  private streamDate?: string;

  info(message: string, context: Record<string, unknown> = {}) {
    this.write('info', { message, ...context });
  }

  warn(message: string, context: Record<string, unknown> = {}) {
    this.write('warn', { message, ...context });
  }

  error(error: unknown, context: Record<string, unknown> = {}) {
    const message =
      error instanceof Error ? (error.stack ?? error.message) : String(error);

    this.write('error', { message, ...context });
  }

  write(level: LogLevel, entry: Record<string, unknown>) {
    const line = `${JSON.stringify({ timestamp: new Date().toISOString(), level, ...entry })}\n`;

    if (process.env.LOGGER === 'console') {
      process.stdout.write(line);
      return;
    }

    this.currentStream().write(line);
  }

  requestLogger = (req: Request, res: Response, next: NextFunction) => {
    const start = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;

      this.write('request', {
        requestId: req.get('x-request-id'),
        method: req.method,
        url: redactUrl(req.originalUrl),
        status: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
        contentLength: Number(res.get('content-length') ?? 0),
        ip: req.ip,
        userAgent: req.get('user-agent'),
      });
    });

    next();
  };

  private currentStream(): fs.WriteStream {
    const today = new Date().toISOString().slice(0, 10);

    if (!this.stream || this.streamDate !== today) {
      this.stream?.end();
      fs.mkdirSync(this.directory, { recursive: true });
      this.stream = fs.createWriteStream(
        path.join(this.directory, `${today}.log`),
        { flags: 'a' },
      );
      this.streamDate = today;
    }

    return this.stream;
  }
}

export const logger = new AppLogger();
