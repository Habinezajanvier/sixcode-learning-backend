import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { rm } from 'fs/promises';
import { Request } from 'express';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

import { UploadedTempFile } from './temp-upload.storage';

@Injectable()
export class TempUploadCleanupInterceptor implements NestInterceptor {
  private readonly logger = new Logger(TempUploadCleanupInterceptor.name);

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = ctx
      .switchToHttp()
      .getRequest<Request & { file?: UploadedTempFile }>();

    return next.handle().pipe(
      finalize(() => {
        const path = request.file?.path;
        if (!path) return;
        rm(path, { force: true }).catch((error: Error) =>
          this.logger.warn(`Could not remove temp upload: ${error.message}`),
        );
      }),
    );
  }
}
