import { ExecutionContext, createParamDecorator } from '@nestjs/common';

import type { AuthUser, AuthenticatedRequest } from '@/types/auth';

export const CurrentUser = createParamDecorator(
  (key: keyof AuthUser | undefined, context: ExecutionContext) => {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();

    return key ? user[key] : user;
  },
);
