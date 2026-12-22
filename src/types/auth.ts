import type { Role } from '@/common/constants.common';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarSeed: string;
  avatarUrl: string | null;
  permissions: string[];
}

export interface AuthenticatedRequest {
  user: AuthUser;
}
