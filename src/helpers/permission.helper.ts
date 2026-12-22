import { Permission, Role } from '@/common/constants.common';
import type { AuthUser } from '@/types/auth';

export function hasPermission(
  user: Pick<AuthUser, 'role' | 'permissions'>,
  ...permissions: Permission[]
) {
  return (
    user.role === Role.ADMIN ||
    permissions.some((permission) => user.permissions.includes(permission))
  );
}
