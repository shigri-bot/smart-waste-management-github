import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { STATUS_LABEL, cap } from '../utils/format';

export const PageHeader = ({ title, subtitle, actions }) => (
  <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
    <div><h1 className="text-2xl font-bold">{title}</h1>{subtitle && <p className="text-sm text-muted mt-0.5">{subtitle}</p>}</div>
    {actions && <div className="flex flex-wrap gap-2 no-print">{actions}</div>}
  </div>
);
export const Card = ({ title, action, children, className = '' }) => (
  <section className={`card p-4 ${className}`}>
    {(title || action) && <div className="flex items-center justify-between mb-3"><h2 className="font-semibold text-base">{title}</h2>{action}</div>}
    {children}
  </section>
);
export const Stat = ({ label, value, hint, tone = 'info', to }) => (
  <div className={`card p-4 tone-${tone}`} style={{ borderTop: '3px solid rgb(var(--c))' }}>
    <div className="text-sm text-muted">{label}</div>
    <div className="font-display text-3xl font-bold mt-1">{value ?? '—'}</div>
    {hint && <div className="text-xs text-muted mt-1">{hint}</div>}
  </div>
);
export const StatusBadge = ({ status }) => <span className={`badge st-${status}`}>{STATUS_LABEL[status] || cap(status)}</span>;
export const PriorityBadge = ({ priority }) => <span className={`badge pr-${priority}`}>{cap(priority)}</span>;
export const Tone = ({ tone = 'neutral', children }) => <span className={`badge tone-${tone}`}>{children}</span>;
export const SimTag = ({ simulated }) => simulated
  ? <span className="badge tone-warn" title="Reading comes from a simulated device, not hardware">Simulated</span>
  : <span className="badge tone-ok" title="Reading comes from a physical ESP32 device">Hardware</span>;

export const Skeleton = ({ className = 'h-24' }) => <div className={`skeleton ${className}`} />;
export const LoadingGrid = ({ n = 4, h = 'h-24' }) => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className={h} />)}</div>;
export const Empty = ({ title, hint, action }) => (
  <div className="text-center py-10 px-4"><div className="font-medium">{title}</div>{hint && <p className="text-sm text-muted mt-1 max-w-sm mx-auto">{hint}</p>}{action && <div className="mt-3">{action}</div>}</div>
);
export const ErrorBox = ({ error, onRetry }) => (
  <div className="card p-4 tone-bad" style={{ borderLeft: '4px solid rgb(var(--c))' }}>
    <div className="font-medium">Something went wrong</div><p className="text-sm text-muted">{error}</p>
    {onRetry && <button className="btn btn-sm mt-2" onClick={onRetry}>Try again</button>}
  </div>
);
/** Renders loading skeleton / error / children(data) */
export const Async = ({ q, children, skeleton }) => q.loading && !q.data ? (skeleton || <LoadingGrid />) : q.error && !q.data ? <ErrorBox error={q.error} onRetry={q.reload} /> : children(q.data);

export function Modal({ open, title, onClose, children, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    ref.current?.querySelector('input,select,textarea,button')?.focus();
    return () => document.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`card w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[90vh] overflow-auto`}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-line">
          <h2 className="font-semibold">{title}</h2>
          <button className="p-1 rounded hover:bg-tint" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
/** const [confirm, ConfirmDialog] = useConfirm(); if (await confirm('Delete?', 'text')) ... */
export function useConfirm() {
  const [st, setSt] = useState(null);
  const ask = (title, body, label = 'Confirm') => new Promise((res) => setSt({ title, body, label, res }));
  const close = (v) => { st.res(v); setSt(null); };
  const dialog = (
    <Modal open={!!st} title={st?.title} onClose={() => close(false)}>
      <p className="text-sm mb-4">{st?.body}</p>
      <div className="flex justify-end gap-2"><button className="btn" onClick={() => close(false)}>Cancel</button><button className="btn btn-danger" onClick={() => close(true)}>{st?.label}</button></div>
    </Modal>
  );
  return [ask, dialog];
}
/** Label + control + hint/error. The label is programmatically tied to the control (htmlFor/id, aria-describedby, aria-invalid). */
export const Field = ({ label, error, hint, children }) => {
  const uid = useId();
  const id = (isValidElement(children) && children.props.id) || `f${uid}`;
  const desc = [hint && `${id}-hint`, error && `${id}-err`].filter(Boolean).join(' ') || undefined;
  const control = isValidElement(children) ? cloneElement(children, { id, 'aria-describedby': desc, 'aria-invalid': error ? true : undefined }) : children;
  return (
    <div className="mb-3"><label className="label" htmlFor={id}>{label}</label>{control}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted mt-1">{hint}</p>}
      {error && <p id={`${id}-err`} className="text-xs mt-1 text-[rgb(var(--st-critical))]">{error}</p>}</div>
  );
};
export const Input = ({ label, hint, error, ...p }) => <Field label={label} hint={hint} error={error}><input className="input" {...p} /></Field>;
export const Select = ({ label, hint, children, ...p }) => <Field label={label} hint={hint}><select className="input" {...p}>{children}</select></Field>;

/** Generic form hook: values, setter, submit with error toast */
export function useForm(initial) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const bind = (k, num) => ({ value: v[k] ?? '', onChange: (e) => setV((s) => ({ ...s, [k]: num && e.target.value !== '' ? Number(e.target.value) : e.target.value })) });
  const submit = (fn) => async (e) => {
    e?.preventDefault(); setBusy(true); setErr('');
    try { await fn(v); } catch (x) { setErr(x.friendly || x.message); } finally { setBusy(false); }
  };
  return { v, setV, bind, busy, err, submit, reset: (n) => setV(n ?? initial) };
}
export const FormError = ({ error }) => error ? <p className="text-sm mb-3 text-[rgb(var(--st-critical))]" role="alert">{error}</p> : null;
export const Tabs = ({ tabs, value, onChange }) => (
  <div className="flex gap-1 border-b border-line mb-4 overflow-x-auto" role="tablist">
    {tabs.map((t) => <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
      className={`px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px ${value === t.value ? 'border-emerald font-medium' : 'border-transparent text-muted hover:text-ink'}`}>{t.label}{t.count != null ? ` (${t.count})` : ''}</button>)}
  </div>
);
