import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { IS_PUBLIC_KEY } from '@/common/decorators/public.decorator';
import { AuthService } from '@/modules/auth/auth.service';
import type { AuthenticatedRequest } from '@/types/auth';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context
      .switchToHttp()
      .getRequest<Request & Partial<AuthenticatedRequest>>();
    const token = this.extractToken(request);

    if (!token) throw new UnauthorizedException('No token provided');

    request.user = await this.authService.authenticate(token);
    return true;
  }

  private extractToken(request: Request): string | null {
    const [scheme, token] = request.get('authorization')?.split(' ') ?? [];
    return scheme === 'Bearer' && token ? token : null;
  }
}
