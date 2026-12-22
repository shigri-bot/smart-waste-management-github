import axios from 'axios';

export const TOKEN_KEY = 'swm_token';
export const REFRESH_KEY = 'swm_refresh';
const BASE = import.meta.env.VITE_API_URL || '/api';
const api = axios.create({ baseURL: BASE, timeout: 30000 });

api.interceptors.request.use((cfg) => {
  const t = localStorage.getItem(TOKEN_KEY);
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

export const saveSession = ({ token, refresh_token }) => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (refresh_token) localStorage.setItem(REFRESH_KEY, refresh_token);
};
export const clearSession = () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(REFRESH_KEY); };

// One refresh at a time: parallel 401s wait for the same request, then retry once with the new token.
let refreshing = null;
const refreshSession = () => {
  const refresh_token = localStorage.getItem(REFRESH_KEY);
  if (!refresh_token) return Promise.reject(new Error('no refresh token'));
  refreshing ||= axios.post(`${BASE}/auth/refresh`, { refresh_token }).then((r) => { saveSession(r.data.data); return r.data.data; }).finally(() => { refreshing = null; });
  return refreshing;
};

api.interceptors.response.use((r) => r, async (err) => {
  const cfg = err.config || {};
  const isAuthCall = /\/auth\/(login|refresh|logout)/.test(cfg.url || '');
  if (err.response?.status === 401 && !isAuthCall && !cfg._retried) {
    cfg._retried = true;
    try { await refreshSession(); return api(cfg); }
    catch { window.dispatchEvent(new Event('swm:unauthorized')); }
  }
  err.friendly = err.response?.data?.details?.length
    ? err.response.data.details.map((d) => `${d.field}: ${d.message}`).join('; ')
    : err.response?.data?.error || (err.code === 'ECONNABORTED' ? 'The server took too long to respond.' : 'Cannot reach the server. Check that the backend is running.');
  return Promise.reject(err);
});

// unwrap {success, data}
export const get = (url, params) => api.get(url, { params }).then((r) => r.data.data);
export const post = (url, body) => api.post(url, body).then((r) => r.data.data);
export const put = (url, body) => api.put(url, body).then((r) => r.data.data);
export const del = (url) => api.delete(url).then((r) => r.data.data);
export default api;
