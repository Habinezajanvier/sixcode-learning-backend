import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable, map } from 'rxjs';

import { isPaginated } from '@/helpers/pagination.helper';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next.handle().pipe(
      map((data: unknown) => {
        if (data instanceof StreamableFile) return data;

        if (isPaginated(data)) {
          return { success: true, data: data.items, meta: data.meta };
        }

        return { success: true, data: data ?? null };
      }),
    );
  }
}
