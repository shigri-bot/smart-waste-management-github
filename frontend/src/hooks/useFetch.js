import { useCallback, useEffect, useRef, useState } from 'react';

/** useFetch(() => get('/x'), [deps]) -> { data, loading, error, reload, setData } */
export default function useFetch(fn, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const fnRef = useRef(fn); fnRef.current = fn;
  const alive = useRef(true);
  const run = useCallback(async (silent) => {
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try { const data = await fnRef.current(); if (alive.current) setState({ data, loading: false, error: null }); }
    catch (e) { if (alive.current) setState((s) => ({ data: silent ? s.data : null, loading: false, error: e.friendly || e.message })); }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { alive.current = true; run(); return () => { alive.current = false; }; }, deps);
  return { ...state, reload: () => run(true), setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}
