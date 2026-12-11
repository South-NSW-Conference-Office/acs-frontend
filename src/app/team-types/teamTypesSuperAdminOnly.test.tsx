import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { grants } from '@/lib/permissions';

// Team types are one catalogue for every union. The API lets only a super admin
// create, edit or delete one (acs-backend routes/teamTypes.js, requireSuperAdmin).
// The list's row menu offered Edit and Retire, and the detail page offered
// "Amend Record", to everyone who could open the page, so a conference admin
// clicked into a 403.
//
// What must hold: only a super admin is offered a change to a team type.

let callerPermissions: string[] = [];

vi.mock('@/contexts/HierarchicalPermissionContext', () => ({
  usePermissions: () => ({
    user: { id: 'u1' },
    hasPermission: (permission: string) => grants(callerPermissions, permission),
  }),
}));
vi.mock('@/components/AdminLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'tt1' }),
  useRouter: () => ({ push: vi.fn() }),
}));

const teamType = {
  _id: 'tt1',
  name: 'Food Relief',
  description: 'Pantries and meals',
  isDefault: false,
  isActive: true,
  teamCount: 2,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-02-01T00:00:00.000Z',
};
vi.mock('@/lib/teamTypes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/teamTypes')>()),
  teamTypeService: {
    getUserTeamTypes: async () => ({ success: true, data: [teamType] }),
    getTeamType: async () => ({ success: true, data: teamType }),
  },
}));

const { default: TeamTypesPage } = await import('./page');
const { default: TeamTypeDetailPage } = await import('./[id]/page');

const CONFERENCE_ADMIN = ['teams.manage:subordinate', 'teams.read'];
const SUPER_ADMIN = ['*'];

describe('team types: only a super admin is offered a change', () => {
  beforeEach(() => {
    callerPermissions = [];
  });

  it('a conference admin sees the list with no Edit or Retire', async () => {
    callerPermissions = CONFERENCE_ADMIN;
    render(<TeamTypesPage />);
    await screen.findByText('Food Relief');
    expect(screen.queryByTitle('Actions')).toBeNull();
  });

  it('a super admin can open Edit and Retire on a row', async () => {
    callerPermissions = SUPER_ADMIN;
    render(<TeamTypesPage />);
    await screen.findByText('Food Relief');
    fireEvent.click(screen.getByTitle('Actions'));
    expect(screen.getByText('Edit')).toBeTruthy();
    expect(screen.getByText('Retire')).toBeTruthy();
  });

  it('a conference admin sees a team type with no Amend Record', async () => {
    callerPermissions = CONFERENCE_ADMIN;
    render(<TeamTypeDetailPage />);
    await screen.findByText('View Teams', { exact: false });
    expect(screen.queryByText('Amend Record')).toBeNull();
  });

  it('a super admin sees Amend Record', async () => {
    callerPermissions = SUPER_ADMIN;
    render(<TeamTypeDetailPage />);
    expect(await screen.findByText('Amend Record')).toBeTruthy();
  });
});
