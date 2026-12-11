// A failed response's body can be a proxy's HTML page or empty (401/403/413/502/504),
// so it is parsed without throwing. Without a message from the API, the status is shown.
export async function readErrorMessage(response: Response, fallback?: string): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === 'object') {
    const { message, error } = body as { message?: unknown; error?: unknown };
    if (typeof message === 'string' && message) return message;
    if (typeof error === 'string' && error) return error;
  }
  const status = response.statusText ? `HTTP ${response.status}: ${response.statusText}` : `HTTP ${response.status}`;
  return fallback ? `${fallback} (${status})` : status;
}
