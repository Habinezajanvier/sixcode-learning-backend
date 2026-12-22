import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { Permission } from '@/common/constants.common';
import { PERMISSIONS_KEY } from '@/common/decorators/permission.decorator';
import { hasPermission } from '@/helpers/permission.helper';
import type { AuthenticatedRequest } from '@/types/auth';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) return true;

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (hasPermission(user, ...required)) return true;

    throw new ForbiddenException("You don't have permission to do this");
  }
}
