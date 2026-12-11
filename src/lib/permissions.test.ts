import { describe, expect, it } from 'vitest';
import { determineRoleCategory, grants, hasFullAccess } from './permissions';
import { MENU_ITEMS } from '@/config/menuConfig';
import type { MenuContext } from '@/types/menu';

// The panel had seven copies of this check and they disagreed. These cases are
// the disagreements: each one failed in at least one old copy.

describe('grants', () => {
  it('treats * and all as everything', () => {
    expect(grants(['*'], 'services.delete')).toBe(true);
    expect(grants(['all'], 'manage_service_types')).toBe(true);
    expect(hasFullAccess(['all'])).toBe(true);
    expect(hasFullAccess(['services.*'])).toBe(false);
  });

  it('lets <resource>.manage cover the other verbs on that resource only', () => {
    expect(grants(['services.manage:own'], 'services.create')).toBe(true);
    expect(grants(['services.manage'], 'services.delete')).toBe(true);
    expect(grants(['services.manage'], 'teams.create')).toBe(false);
  });

  it('matches a scoped grant to its action, and update never implies delete', () => {
    expect(grants(['churches.update:own'], 'churches.update')).toBe(true);
    expect(grants(['churches.update:own'], 'churches.delete')).toBe(false);
  });

  it('allows nothing for no permissions', () => {
    expect(grants([], 'services.read')).toBe(false);
    expect(grants(undefined, 'services.read')).toBe(false);
    expect(grants(null, '*')).toBe(false);
  });
});

describe('the Settings menu item', () => {
  const settings = MENU_ITEMS.find((item) => item.id === 'settings');
  const context = (permissions: string[]) => ({ permissions }) as unknown as MenuContext;

  it('shows for full access spelled all, as the API allows it', () => {
    // The old condition checked '*' only.
    expect(settings?.condition?.(context(['all']))).toBe(true);
    expect(settings?.condition?.(context(['manage_service_types']))).toBe(true);
    expect(settings?.condition?.(context(['services.read']))).toBe(false);
  });
});

describe('determineRoleCategory', () => {
  it('calls a level-0 union admin a union admin, not a super admin', () => {
    expect(determineRoleCategory(['conferences.update'], 0, 'union_admin', null)).toBe('union_admin');
    expect(determineRoleCategory(['all'], 0, null, null)).toBe('super_admin');
  });
});
