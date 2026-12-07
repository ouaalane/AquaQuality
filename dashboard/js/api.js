// REST client for the backend (`/api`, see contracts/README.md). All routes are open (no token).

export class ApiError extends Error {
  constructor(status, message) {
    super(message || `HTTP ${status}`);
    this.status = status;
  }
}

async function request(base, method, path, { body, timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal, cache: 'no-store', credentials: 'same-origin',
    });
  } catch (e) {
    throw new ApiError(0, e.name === 'AbortError' ? 'Request timed out' : 'Server unreachable');
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  const text = await res.text();
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (!res.ok) throw new ApiError(res.status, data?.error);
  return data;
}

export function createApi(base) {
  return {
    profiles: () => request(base, 'GET', '/profiles'),
    status: () => request(base, 'GET', '/status'),       // { online, lastSeenAt, status }
    latest: () => request(base, 'GET', '/latest'),       // { reading }
    forecast: () => request(base, 'GET', '/forecast'),   // { forecast }
    history: ({ from, to, interval }) => request(base, 'GET', `/history?${new URLSearchParams({ from, to, interval })}`),
    postProfile: (profileId) => request(base, 'POST', '/profile', { body: { profileId } }),
    postWaterReplaced: () => request(base, 'POST', '/water-replaced', { body: { confirm: 'WATER_REPLACED' } }),
  };
}
