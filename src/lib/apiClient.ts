export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const contentType = response.headers.get('content-type') ?? '';
  const rawBody = await response.text();

  let parsed: unknown = null;
  const trimmed = rawBody.trim();
  const looksLikeJson =
    contentType.toLowerCase().includes('application/json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (trimmed.length > 0 && looksLikeJson) {
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new Error(
        `Server returned invalid JSON for ${url} (HTTP ${response.status}).`,
      );
    }
  } else if (trimmed.length > 0) {
    const snippet = trimmed.slice(0, 60).replace(/\s+/g, ' ');
    throw new Error(
      `API endpoint ${url} returned non-JSON content (HTTP ${response.status}${contentType ? `, ${contentType}` : ''}: "${snippet}").`,
    );
  }

  if (!response.ok) {
    const serverError =
      parsed &&
      typeof parsed === 'object' &&
      'error' in parsed &&
      typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Request to ${url} failed with HTTP ${response.status}.`;
    throw new Error(serverError);
  }

  if (parsed === null) {
    throw new Error(`API endpoint ${url} returned an empty response (HTTP ${response.status}).`);
  }

  return parsed as T;
}
