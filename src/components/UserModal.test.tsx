import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { grants } from '@/lib/permissions';
import { ToastProvider } from '@/contexts/ToastContext';
import type { User, HierarchicalEntity, Role } from '@/types/rbac';

// Editing a user saves the details with PUT /api/users/:id, then gives each new
// role with POST /api/users/:id/roles and takes each dropped one away with
// DELETE /api/users/:id/roles/:organizationId (acs-backend routes/users.js).
// The API refuses a role change it will not allow with a 403 or 400 and a
// message, e.g. "You do not have permission to change this user's roles". The
// modal never looked at those two replies, so a refused change closed the modal
// with "Member updated" and the role stayed as it was.
//
// What must hold: a refused role change shows the API's message and the save is
// not reported as done.

const callerPermissions = ['users.update', 'users.assign_role'];
vi.mock('@/contexts/HierarchicalPermissionContext', () => {
  const auth = { hasPermission: (permission: string) => grants(callerPermissions, permission) };
  return { usePermissions: () => auth };
});

const hope = { _id: 'c1', name: 'Hope Church', type: 'church' } as HierarchicalEntity;
const grace = { _id: 'c2', name: 'Grace Church', type: 'church' } as HierarchicalEntity;
vi.mock('@/lib/hierarchicalService', () => ({
  HierarchicalService: {
    getAllUserEntities: async () => ({ unions: [], conferences: [], churches: [hope, grace] }),
  },
}));

const churchAdmin = { _id: 'r1', name: 'church_admin', displayName: 'Church Admin', level: 'church' } as Role;

const user = {
  _id: 'u1',
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.invalid',
  verified: true,
  hierarchicalAssignments: [{ entity: hope, role: churchAdmin, assignedAt: '2026-01-01T00:00:00.000Z' }],
} as User;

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

const ROLE_REFUSAL = 'You cannot give the role "church_admin" there';
const REMOVE_REFUSAL = "You do not have permission to change this user's roles";

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (url.includes('/api/roles')) return json(200, { success: true, data: [churchAdmin] });
      if (method === 'POST' && url.endsWith('/api/users/u1/roles')) return json(403, { success: false, message: ROLE_REFUSAL });
      if (method === 'DELETE' && url.endsWith('/api/users/u1/roles/c1')) return json(403, { success: false, message: REMOVE_REFUSAL });
      if (url.endsWith('/api/users/u1')) return json(200, user);
      return json(404, { message: `unexpected ${method} ${url}` });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { default: UserModal } = await import('./UserModal');

const openEditor = async (onSave: () => void) => {
  render(
    <ToastProvider>
      <UserModal isOpen onClose={() => {}} onSave={onSave} user={user} />
    </ToastProvider>
  );
  await screen.findByRole('option', { name: 'Grace Church (church)' });
};

describe('a refused role change in the user editor', () => {
  it('shows the API message when a new role is refused', async () => {
    const onSave = vi.fn();
    await openEditor(onSave);
    const [entitySelect, roleSelect] = screen.getAllByRole('combobox');
    fireEvent.change(entitySelect, { target: { value: 'c2' } });
    fireEvent.change(roleSelect, { target: { value: 'church_admin' } });
    fireEvent.click(screen.getByText('Add Assignment'));
    fireEvent.click(screen.getByText('Update User'));
    expect(await screen.findByText(ROLE_REFUSAL)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the API message when removing a role is refused', async () => {
    const onSave = vi.fn();
    await openEditor(onSave);
    const [entitySelect, roleSelect] = screen.getAllByRole('combobox');
    fireEvent.change(entitySelect, { target: { value: 'c2' } });
    fireEvent.change(roleSelect, { target: { value: 'church_admin' } });
    fireEvent.click(screen.getByText('Add Assignment'));
    fireEvent.click(screen.getAllByTitle('Remove assignment')[0]);
    fireEvent.click(screen.getByText('Update User'));
    expect(await screen.findByText(REMOVE_REFUSAL)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });
});
