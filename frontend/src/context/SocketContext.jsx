import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';
import { TOKEN_KEY } from '../services/api';

const Ctx = createContext({ socket: null, connected: false });
export const useSocket = () => useContext(Ctx);

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!user) return undefined;
    // auth is a function so a renewed token is used on every (re)connect
    const s = io(import.meta.env.VITE_SOCKET_URL || undefined, { auth: (cb) => cb({ token: localStorage.getItem(TOKEN_KEY) }), transports: ['websocket', 'polling'] });
    s.on('connect', () => setConnected(true)); s.on('disconnect', () => setConnected(false));
    setSocket(s);
    return () => { s.disconnect(); setSocket(null); setConnected(false); };
  }, [user]);
  return <Ctx.Provider value={{ socket, connected }}>{children}</Ctx.Provider>;
}
/** Subscribe to a socket event for the lifetime of the component. */
export function useSocketEvent(event, handler) {
  const { socket } = useSocket();
  const ref = useRef(handler); ref.current = handler;
  useEffect(() => {
    if (!socket) return undefined;
    const fn = (p) => ref.current(p);
    socket.on(event, fn);
    return () => socket.off(event, fn);
  }, [socket, event]);
}
