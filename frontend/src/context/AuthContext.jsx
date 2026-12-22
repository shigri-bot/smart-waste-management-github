import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { get, post, TOKEN_KEY, REFRESH_KEY, saveSession, clearSession } from '../services/api';
import { can as canFn } from '../utils/nav';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(!!localStorage.getItem(TOKEN_KEY));

  const logout = useCallback(() => {
    const refresh_token = localStorage.getItem(REFRESH_KEY);
    if (refresh_token) post('/auth/logout', { refresh_token }).catch(() => {}); // revoke server-side, best effort
    clearSession(); setUser(null);
  }, []);
  const refresh = useCallback(() => get('/auth/me').then(setUser), []);

  useEffect(() => {
    if (localStorage.getItem(TOKEN_KEY)) refresh().catch(logout).finally(() => setBooting(false));
    const onUnauth = () => logout();
    window.addEventListener('swm:unauthorized', onUnauth);
    return () => window.removeEventListener('swm:unauthorized', onUnauth);
  }, [logout, refresh]);

  const login = async (email, password) => {
    const { user: u, ...tokens } = await post('/auth/login', { email, password });
    saveSession(tokens); setUser(u); return u;
  };
  const can = (perm) => canFn(user, perm);
  return <Ctx.Provider value={{ user, booting, login, logout, refresh, can }}>{children}</Ctx.Provider>;
}
