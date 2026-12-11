import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PermissionCategory } from './PermissionCategory';

// Roles > a role > Permissions > "Community Services" took the whole page down with
// "Cannot read properties of undefined (reading 'charAt')". The API's catalog
// (GET /api/permissions/available-for-role) lists `manage_service_types` in that
// category: a permission name with no dot, which the API's service-types routes
// check by that exact name. The page split every key on '.' and read the action.
//
// What must hold: every permission the API lists renders, dot or not.

// The services category as the API sent it on 2026-12-11.
const SERVICES = [
  { key: 'manage_service_types', label: 'Manage Service Types', description: 'Manage service types' },
  { key: 'services.read', label: 'View Services', description: 'View services' },
  { key: 'services.create', label: 'Create Services', description: 'Create services' },
  { key: 'services.manage', label: 'Manage Services', description: 'Manage services' },
];

const renderCategory = () =>
  render(
    <PermissionCategory
      category={{ id: 'services', name: 'Community Services', description: '', level: 'church' }}
      permissions={SERVICES}
      hasPermission={(key) => key.startsWith('services.')}
      togglePermission={() => {}}
      toggleCategoryPermissions={() => {}}
      hasAnyPermission
      hasAllPermissions={false}
      isReadOnly
    />
  );

describe('PermissionCategory', () => {
  it('renders a permission whose name has no dot', () => {
    renderCategory();
    expect(screen.getByText('Manage Service Types')).toBeTruthy();
  });

  it('still names dotted permissions by their action', () => {
    renderCategory();
    expect(screen.getByText('Create')).toBeTruthy();
    expect(screen.getByText('Full Management')).toBeTruthy();
  });
});
