import { describe, it, expect } from 'vitest';
import { readErrorMessage } from './errorMessage';

describe('readErrorMessage', () => {
  it('gives a plain sentence with the status when a proxy answers with an HTML page', async () => {
    const response = new Response('<html><body>502 Bad Gateway</body></html>', {
      status: 502,
      statusText: 'Bad Gateway',
      headers: { 'Content-Type': 'text/html' },
    });
    expect(await readErrorMessage(response, 'Failed to create team')).toBe(
      'Failed to create team (HTTP 502: Bad Gateway)'
    );
  });

  it("gives the API's message from a JSON body", async () => {
    const response = Response.json({ success: false, message: 'Team name already taken' }, { status: 409 });
    expect(await readErrorMessage(response, 'Failed to create team')).toBe('Team name already taken');
  });

  it("gives the API's error field when there is no message", async () => {
    const response = Response.json({ error: 'Insufficient permissions' }, { status: 403 });
    expect(await readErrorMessage(response, 'Failed to delete role')).toBe('Insufficient permissions');
  });

  it('works with an empty body', async () => {
    const response = new Response(null, { status: 401, statusText: 'Unauthorized' });
    expect(await readErrorMessage(response, 'Failed to fetch quota status')).toBe(
      'Failed to fetch quota status (HTTP 401: Unauthorized)'
    );
  });

  it('gives only the status when the caller has no fallback', async () => {
    const response = new Response('', { status: 504, statusText: 'Gateway Timeout' });
    expect(await readErrorMessage(response)).toBe('HTTP 504: Gateway Timeout');
  });

  it('leaves out an empty status text', async () => {
    const response = new Response('', { status: 413 });
    expect(await readErrorMessage(response, 'Failed to upload profile avatar')).toBe(
      'Failed to upload profile avatar (HTTP 413)'
    );
  });
});
