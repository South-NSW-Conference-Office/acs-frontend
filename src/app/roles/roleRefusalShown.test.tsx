import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { grants } from '@/lib/permissions';
import { ToastProvider } from '@/contexts/ToastContext';
import type { Role } from '@/types/rbac';

// The API refuses a role change it will not allow with a 403 and a message
// (acs-backend routes/roles.js), e.g. "You cannot give permissions you do not
// hold: teams.create". The panel threw a fixed "Failed to update role" without
// reading the body, and the role screens then showed "An unexpected error
// occurred" or "Could not add teams.create", so the admin never learned why.
//
// What must hold: when the API refuses a role save, the admin sees its message.

const REFUSAL = 'You cannot give permissions you do not hold: teams.create';

const callerPermissions = ['roles.read', 'roles.update', 'users.read'];
vi.mock('@/contexts/HierarchicalPermissionContext', () => {
  const auth = {
    hasPermission: (permission: string) => grants(callerPermissions, permission),
    currentLevel: 1,
  };
  return { usePermissions: () => auth, useAuth: () => auth };
});
vi.mock('@/components/AdminLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'r1' }),
  useRouter: () => ({ push: vi.fn() }),
}));

const role: Role = {
  _id: 'r1',
  name: 'church_helper',
  displayName: 'Church Helper',
  level: 'church',
  description: 'Helps at a church',
  permissions: ['teams.read'],
  isSystem: false,
} as Role;

const catalog = {
  teams: [
    { key: 'teams.read', label: 'View Teams', description: 'View teams' },
    { key: 'teams.create', label: 'Create Teams', description: 'Create teams' },
  ],
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Node 22+ has its own localStorage, undefined without --localstorage-file, which hides jsdom's.
const memoryStorage = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
};

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'PUT' && url.includes('/api/roles/r1')) return json(403, { success: false, message: REFUSAL });
      if (url.includes('/api/roles')) return json(200, { success: true, data: [role] });
      if (url.includes('/api/permissions/available-for-role')) return json(200, { permissions: catalog });
      return json(404, { message: `unexpected ${method} ${url}` });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { default: RoleModal } = await import('@/components/RoleModal');
const { default: RolePermissionsPage } = await import('./[id]/permissions/page');

describe('a refused role save shows the API message', () => {
  it('in the role editor', async () => {
    const onSave = vi.fn();
    render(
      <ToastProvider>
        <RoleModal isOpen onClose={() => {}} onSave={onSave} role={role} />
      </ToastProvider>
    );
    await screen.findByText('Create teams');
    fireEvent.click(screen.getByText('Update Role'));
    expect(await screen.findByText(REFUSAL)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('on the role permissions page', async () => {
    render(
      <ToastProvider>
        <RolePermissionsPage />
      </ToastProvider>
    );
    await screen.findByText('Church Helper');
    fireEvent.click(screen.getByRole('button', { name: /Team Management/ }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Toggle Create Teams' }));
    expect(await screen.findByText(REFUSAL)).toBeTruthy();
  });
});
