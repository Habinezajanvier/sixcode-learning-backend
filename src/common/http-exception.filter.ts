import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';

import { logger, redactUrl } from '@/utils/logger';

interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: { message: string }[];
}

const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_UNIQUE_VIOLATION = '23505';
const PG_CHECK_VIOLATION = '23514';

const STATUS_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
  416: 'RANGE_NOT_SATISFIABLE',
  429: 'TOO_MANY_REQUESTS',
  502: 'BAD_GATEWAY',
  503: 'SERVICE_UNAVAILABLE',
};

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    const error = this.toErrorBody(exception);

    if (error.statusCode >= 500) {
      logger.error(exception, {
        method: request.method,
        url: redactUrl(request.url),
      });
    }

    response.status(error.statusCode).json({ success: false, error });
  }

  private toErrorBody(exception: unknown): ErrorBody {
    if (exception instanceof HttpException) return this.fromHttp(exception);

    if (exception instanceof QueryFailedError) {
      const body = this.fromDatabase(exception);
      if (body) return body;
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    };
  }

  private fromHttp(exception: HttpException): ErrorBody {
    const statusCode = exception.getStatus();
    const payload = exception.getResponse();
    const message =
      typeof payload === 'object' && 'message' in payload
        ? (payload.message as string | string[])
        : exception.message;

    if (Array.isArray(message)) {
      return {
        statusCode,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: message.map((detail) => ({ message: detail })),
      };
    }

    return {
      statusCode,
      code: STATUS_CODES[statusCode] ?? 'HTTP_ERROR',
      message,
    };
  }

  private fromDatabase(exception: QueryFailedError): ErrorBody | null {
    const { code, detail } = exception.driverError as {
      code?: string;
      detail?: string;
    };

    switch (code) {
      case PG_UNIQUE_VIOLATION:
        return {
          statusCode: HttpStatus.CONFLICT,
          code: 'CONFLICT',
          message: detail ?? 'Record already exists',
        };
      case PG_FOREIGN_KEY_VIOLATION:
        return detail?.includes('is still referenced')
          ? {
              statusCode: HttpStatus.CONFLICT,
              code: 'CONFLICT',
              message: 'Record is still referenced by other records',
            }
          : {
              statusCode: HttpStatus.BAD_REQUEST,
              code: 'BAD_REQUEST',
              message: detail ?? 'Referenced record does not exist',
            };
      case PG_CHECK_VIOLATION:
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          code: 'BAD_REQUEST',
          message: 'Value violates a data constraint',
        };
      default:
        return null;
    }
  }
}
