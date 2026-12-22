import { createContext, useCallback, useContext, useState } from 'react';
const Ctx = createContext(null);
export const useToast = () => useContext(Ctx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((kind, text) => {
    const id = Math.random().toString(36).slice(2);
    setItems((s) => [...s, { id, kind, text }]);
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), 4500);
  }, []);
  const api = { success: (t) => push('ok', t), error: (t) => push('bad', t), info: (t) => push('info', t) };
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-sm" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`tone-${t.kind === 'ok' ? 'ok' : t.kind === 'bad' ? 'bad' : 'info'} card px-4 py-3 text-sm shadow-lg border-l-4`} style={{ borderLeftColor: 'rgb(var(--c))' }}>{t.text}</div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
