// The one answer to "does this permission list allow X?" in the admin panel.
// It matches the API's checkPermission (acs-backend middleware/auth.js), so a
// button the panel shows is a request the API accepts.
//
// There used to be seven copies of this check (AuthService, the permission
// context, the menu hook, the menu config, the permission resolver, the role
// editor and the role modal). They drifted: some counted 'all' as everything,
// some did not; only two knew that '<resource>.manage' covers the other verbs.
// The lint rule acs/permission-check-via-grants keeps new copies out.

import type { RoleCategory } from '@/types/menu';

type PermissionList = readonly string[] | null | undefined;

/** True when the list grants everything: '*' or 'all'. */
export function hasFullAccess(permissions: PermissionList): boolean {
  return !!permissions && (permissions.includes('*') || permissions.includes('all'));
}

/**
 * A permission name, read. Most are '<resource>.<action>' with an optional ':<scope>'.
 * Some are bare names the API checks as they are, such as 'manage_service_types';
 * those have no resource or action to read.
 */
export type ParsedPermission =
  | { kind: 'action'; resource: string; action: string; scope: string | null }
  | { kind: 'named'; name: string };

export function parsePermissionKey(key: string): ParsedPermission {
  const dot = key.indexOf('.');
  if (dot === -1) return { kind: 'named', name: key };
  const [action, scope] = key.slice(dot + 1).split(':');
  return { kind: 'action', resource: key.slice(0, dot), action, scope: scope ?? null };
}

/**
 * Whether `permissions` allows `permission`. Rules, same as the API:
 * - '*' or 'all' allows everything;
 * - an exact match allows it;
 * - '<resource>.*' allows every action on that resource;
 * - '<resource>.manage' (scoped or not) allows every action on that resource;
 * - '<resource>.<action>:<scope>' allows '<resource>.<action>'.
 * Update does not imply delete, and nothing crosses resources.
 */
export function grants(permissions: PermissionList, permission: string): boolean {
  if (!permissions || permissions.length === 0) return false;
  if (hasFullAccess(permissions)) return true;
  if (permissions.includes(permission)) return true;

  const [resource, action] = permission.split('.');
  if (permissions.includes(`${resource}.*`)) return true;

  return permissions.some((granted) => {
    const [grantedResource, grantedActionWithScope] = String(granted).split('.');
    if (grantedResource !== resource || !grantedActionWithScope) return false;
    const [grantedAction] = grantedActionWithScope.split(':');
    if (grantedAction === 'manage') return true;
    return grantedActionWithScope.includes(':') && grantedAction === action;
  });
}

/**
 * The user's role category, used by the menu and the layout. Full access is
 * super admin. Hierarchy level 0 alone is not: union_admin is level 0 too.
 */
export function determineRoleCategory(
  permissions: readonly string[],
  hierarchyLevel: number,
  roleName: string | null,
  teamRole: 'leader' | 'member' | 'communications' | null
): RoleCategory {
  if (hasFullAccess(permissions)) {
    return 'super_admin';
  }

  // Check role name for explicit category
  if (roleName) {
    const lowerRole = roleName.toLowerCase();
    if (lowerRole.includes('super_admin')) return 'super_admin';
    if (lowerRole.includes('union_admin')) return 'union_admin';
    if (lowerRole.includes('conference_admin')) return 'conference_admin';
    if (lowerRole.includes('viewer')) return 'viewer';
  }

  // Map hierarchy level to role category
  // Level 0 = Union level (super_admin or union_admin)
  // Level 1 = Conference level
  // Level 2 = Church level
  // Level 3 = Team level
  // Level 4 = Service level
  switch (hierarchyLevel) {
    case 0:
      if (roleName?.includes('union')) return 'union_admin';
      return 'super_admin';
    case 1:
      return 'conference_admin';
    case 2:
      return 'team_leader';
    case 3:
    case 4:
      if (teamRole === 'leader') return 'team_leader';
      if (teamRole === 'communications') return 'communications';
      return 'team_member';
    default:
      return 'viewer';
  }
}
