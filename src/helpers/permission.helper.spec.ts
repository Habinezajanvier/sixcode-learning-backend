import { Permission, Role } from '@/common/constants.common';
import { hasPermission } from './permission.helper';

describe('hasPermission', () => {
  it('grants every permission to admins', () => {
    expect(
      hasPermission({ role: Role.ADMIN, permissions: [] }, Permission.ACADEMY),
    ).toBe(true);
  });

  it('grants a permission the user holds', () => {
    expect(
      hasPermission(
        { role: Role.USER, permissions: [Permission.ACADEMY] },
        Permission.ACADEMY,
      ),
    ).toBe(true);
  });

  it('refuses users without the permission', () => {
    expect(
      hasPermission({ role: Role.USER, permissions: [] }, Permission.ACADEMY),
    ).toBe(false);
  });
});
