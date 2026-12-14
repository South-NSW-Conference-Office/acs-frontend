import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// Opening an invitation link asked the API
// GET /api/auth/check-verification-token/<token>. The API logged the path of every
// request, so each invitation token sat in its log, and whoever read the log set
// the invited admin's password. The token now goes in a POST body.
//
// What must hold: the page sends the invitation token in a request body, never
// in a URL.

const TOKEN = 'c0ffee'.repeat(10) + 'f00d';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams({ token: TOKEN }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('next/image', () => ({ default: () => null }));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url.endsWith('/api/auth/check-verification-token') && init?.method === 'POST') {
    return json(200, {
      success: true,
      data: { email: 'invitee@example.org', name: 'Invitee', verified: false, passwordSet: false, requiresPasswordSetup: true },
    });
  }
  return json(404, { success: false, message: 'Route not found' });
});

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { default: VerifyEmail } = await import('./page');

describe('the invitation page', () => {
  it('checks the link with the token in the body, not the URL', async () => {
    render(<VerifyEmail />);

    expect(await screen.findByText('Welcome, Invitee!')).toBeTruthy();
    for (const [url] of fetchMock.mock.calls) expect(String(url)).not.toContain(TOKEN);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ token: TOKEN });
  });
});
