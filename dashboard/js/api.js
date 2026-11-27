// REST client for the backend (`/api`). Read routes are open; mutating routes
// require the operator admin token (X-Aqua-Admin-Token) and are additionally
// restricted to the trusted network by Nginx.

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message || code || `HTTP ${status}`);
    this.status = status; this.code = code;
  }
}

const TOKEN_KEY = 'aqua.adminToken';

export function getToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}
export function setToken(t) {
  try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
}

async function request(base, method, path, { body, token, timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers['X-Aqua-Admin-Token'] = token;
  let res;
  try {
    res = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal, cache: 'no-store', credentials: 'same-origin',
    });
  } catch (e) {
    throw new ApiError(0, 'network', e.name === 'AbortError' ? 'Request timed out' : 'Server unreachable');
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  const text = await res.text();
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'http_error', data?.message || `HTTP ${res.status}`);
  return data;
}

export function createApi(base) {
  return {
    profiles: () => request(base, 'GET', '/profiles'),
    status: () => request(base, 'GET', '/status'),
    latest: async () => {
      try { return await request(base, 'GET', '/latest'); } catch (e) { if (e.status === 404) return null; throw e; }
    },
    forecast: async () => {
      try { return await request(base, 'GET', '/forecast'); } catch (e) { if (e.status === 404) return null; throw e; }
    },
    async history({ from, to, resolution }) {
      const points = []; const gaps = []; let meta = null; let cursor = null;
      for (let page = 0; page < 20; page++) {
        const q = new URLSearchParams({ from, to, resolution, limit: '2000' });
        if (cursor) q.set('cursor', cursor);
        const r = await request(base, 'GET', `/history?${q}`);
        meta = meta || r;
        points.push(...(r?.points || []));
        gaps.push(...(r?.gaps || []));
        cursor = r?.nextCursor;
        if (!cursor) break;
      }
      return { ...(meta || {}), points, gaps };
    },
    postConfig: (body, token) => request(base, 'POST', '/config', { body, token }),
    postReset: (token) => request(base, 'POST', '/reset', { body: { confirm: 'WATER_REPLACED' }, token }),
  };
}
