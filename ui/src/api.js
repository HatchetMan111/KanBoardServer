export const boot = window.KB_MODERN || {
  user: null,
  csrf: '',
  appName: 'KanBoard',
  apiUrl: '/modern/api',
  loginUrl: '/modern/login',
  logoutUrl: '/modern/logout',
  modernUrl: '/modern',
  classicUrl: '/dashboard',
  assetBase: '/plugins/ModernUI/Assets',
};

let csrfToken = boot.csrf || '';
let unauthorizedHandler = null;

export function setCsrf(token) {
  if (typeof token === 'string' && token) csrfToken = token;
}

export function getCsrf() {
  return csrfToken;
}

export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function api(action, { method = 'GET', params = {}, body } = {}) {
  const url = new URL(boot.apiUrl, window.location.origin);
  url.searchParams.set('action', action);
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  });

  const headers = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRF-Token'] = csrfToken;
  }

  let res;
  try {
    res = await fetch(url.toString(), {
      method,
      headers,
      credentials: 'same-origin',
      body: method === 'POST' && body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Server nicht erreichbar. Bitte Verbindung prüfen.', 0);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (res.status === 401) {
    if (typeof unauthorizedHandler === 'function') unauthorizedHandler();
    throw new ApiError('Sitzung abgelaufen. Bitte neu anmelden.', 401);
  }

  if (!res.ok || (data && data.ok === false)) {
    throw new ApiError((data && data.error) || `Anfrage fehlgeschlagen (${res.status})`, res.status);
  }

  if (data && typeof data.csrf === 'string') setCsrf(data.csrf);
  return data;
}

export async function loginRequest(username, password) {
  let res;
  try {
    res = await fetch(boot.loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken || boot.csrf || '',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      body: JSON.stringify({ username, password }),
    });
  } catch {
    throw new ApiError('Server nicht erreichbar. Bitte Verbindung prüfen.', 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || data.ok === false) {
    throw new ApiError((data && data.error) || 'Anmeldung fehlgeschlagen.', res.status);
  }
  return data;
}

export async function logoutRequest() {
  try {
    await fetch(boot.logoutUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken || boot.csrf || '',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      body: '{}',
    });
  } catch {
    // ignore – reload clears the view anyway
  }
}
