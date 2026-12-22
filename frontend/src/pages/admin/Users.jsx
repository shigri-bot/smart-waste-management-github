import { useState } from 'react';
import { Check, KeyRound, Pencil, Plus, UserCheck, UserX, X } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { get, post, put } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import DataTable from '../../components/DataTable';
import { Async, Card, Empty, FormError, Input, Modal, PageHeader, Select, Tabs, Tone, useConfirm, useForm } from '../../components/Ui';
import { ago, fmtDateTime } from '../../utils/format';
import { roleLabel } from '../../utils/nav';

/** Grouped permission checkboxes. manage ⇒ view is enforced both here and on the server. */
function PermissionEditor({ role, value, onChange, data }) {
  if (role === 'admin') return <p className="text-sm card p-3 bg-tint">Administrators always have every permission, including user management and settings. This cannot be restricted.</p>;
  if (role === 'employee') return <p className="text-sm card p-3 bg-tint">Drivers use the driver app only: their own routes, tasks, schedule and history. They hold no staff permissions.</p>;
  const set = new Set(value);
  const toggle = (key) => {
    const n = new Set(set);
    if (n.has(key)) { n.delete(key); if (key.endsWith('.view')) n.delete(key.replace('.view', '.manage')); }
    else { n.add(key); if (key.endsWith('.manage')) n.add(key.replace('.manage', '.view')); }
    onChange([...n]);
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3 text-xs"><span className="text-muted self-center">Start from:</span>
        {['viewer', 'supervisor'].map((r) => <button type="button" key={r} className="btn btn-sm" onClick={() => onChange(data.presets[r])}>{roleLabel(r)} preset</button>)}
        <button type="button" className="btn btn-sm" onClick={() => onChange([])}>Clear all</button></div>
      <div className="grid sm:grid-cols-2 gap-3">
        {data.catalog.map((g) => (
          <fieldset key={g.group} className="card p-3"><legend className="text-xs font-medium px-1">{g.group}</legend>
            {g.items.map(([key, label]) => (
              <label key={key} className="flex items-start gap-2 text-sm py-0.5"><input type="checkbox" className="mt-1" checked={set.has(key)} onChange={() => toggle(key)} />{label}</label>))}
          </fieldset>))}
      </div>
    </div>
  );
}

function UserForm({ user, data, actor, onDone, onClose, approving }) {
  const toast = useToast();
  const editing = !!user && !approving;
  const roleOptions = data.roles.filter((r) => actor.role === 'admin' || r.value !== 'admin');
  const f = useForm(user ? { full_name: user.full_name, email: user.email, phone: user.phone || '', password: '', role: approving ? 'viewer' : user.role,
    permissions: approving ? data.presets.viewer : (user.permissions || []) } : { full_name: '', email: '', phone: '', password: '', role: 'viewer', permissions: data.presets.viewer });
  const setRole = (role) => f.setV((v) => ({ ...v, role, permissions: data.presets[role] || [] }));
  const lockedRole = editing && user.role === 'employee';
  const save = f.submit(async (v) => {
    const perms = ['viewer', 'supervisor'].includes(v.role) ? v.permissions : [];
    if (approving) { await post(`/users/${user.id}/approve`, { role: v.role, permissions: perms }); toast.success(`${user.full_name} approved as ${roleLabel(v.role)}`); }
    else if (editing) { await put(`/users/${user.id}`, { full_name: v.full_name, phone: v.phone || null, ...(lockedRole ? {} : { role: v.role, permissions: perms }) }); toast.success('User updated'); }
    else { await post('/users', { full_name: v.full_name, email: v.email, phone: v.phone || null, password: v.password, role: v.role, permissions: perms }); toast.success('User created'); }
    onDone(); onClose();
  });
  return (
    <form onSubmit={save}>
      {approving && <p className="text-sm mb-3">Choose what <strong>{user.full_name}</strong> ({user.email}) may do. You can change this later.</p>}
      {!approving && (<div className="grid sm:grid-cols-2 gap-x-4">
        <Input label="Full name" required {...f.bind('full_name')} />
        <Input label="Email" type="email" required disabled={editing} {...f.bind('email')} />
        <Input label="Phone" hint="Needed for SMS alerts" {...f.bind('phone')} />
        {!editing && <Input label="Temporary password" type="password" minLength={8} required hint="At least 8 characters; user can change it in Profile" {...f.bind('password')} />}
      </div>)}
      <Select label="Role" value={f.v.role} disabled={lockedRole} onChange={(e) => setRole(e.target.value)}>{roleOptions.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select>
      <PermissionEditor role={f.v.role} value={f.v.permissions} onChange={(p) => f.setV((v) => ({ ...v, permissions: p }))} data={data} />
      <FormError error={f.err} />
      <div className="flex justify-end gap-2 mt-4"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>{approving ? 'Approve access' : 'Save user'}</button></div>
    </form>
  );
}

function PasswordForm({ user, onClose }) {
  const toast = useToast();
  const f = useForm({ password: '' });
  const go = f.submit(async (v) => { await put(`/users/${user.id}/password`, v); toast.success('Password set'); onClose(); });
  return (<form onSubmit={go}><Input label={`New password for ${user.full_name}`} type="password" minLength={8} required {...f.bind('password')} /><FormError error={f.err} />
    <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Set password</button></div></form>);
}

const ACTION = { 'user.create': 'Created user', 'user.update': 'Changed user', 'user.approve': 'Approved request', 'user.reject': 'Rejected request',
  'user.password_reset': 'Set password', 'settings.update': 'Changed settings', 'vehicle.maintenance': 'Recorded maintenance' };
const detail = (r) => {
  const d = r.detail || {};
  if (r.action === 'user.update' && d.from && d.to) return [d.from.role !== d.to.role && `role ${d.from.role} → ${d.to.role}`, d.from.is_active !== d.to.is_active && (d.to.is_active ? 'enabled' : 'disabled'),
    JSON.stringify(d.from.permissions) !== JSON.stringify(d.to.permissions) && `permissions ${d.from.permissions.length} → ${d.to.permissions.length}`].filter(Boolean).join(', ') || 'no visible change';
  if (r.action === 'user.approve') return `role ${d.role}`;
  if (r.action === 'user.create') return `role ${d.role}`;
  return Object.keys(d).length ? JSON.stringify(d).slice(0, 120) : '';
};
function AuditTab() {
  const [page, setPage] = useState(1);
  const q = useFetch(() => get('/audit-logs', { page, size: 20 }), [page]);
  return (
    <Card><Async q={q}>{(d) => (<>
      {d.items.length === 0 ? <Empty title="No audit entries yet" /> : (
        <table className="w-full"><thead><tr><th className="th">When</th><th className="th">Who</th><th className="th">Action</th><th className="th">Target</th><th className="th">Details</th></tr></thead>
          <tbody>{d.items.map((r) => <tr key={r.id}><td className="td whitespace-nowrap">{fmtDateTime(r.created_at)}</td><td className="td">{r.actor_name}</td><td className="td">{ACTION[r.action] || r.action}</td><td className="td">{r.target_name || r.entity || '—'}</td><td className="td text-muted">{detail(r)}</td></tr>)}</tbody></table>)}
      {d.total > d.size && <div className="flex items-center justify-between pt-3 text-sm text-muted"><span>{d.total} entries</span><div className="flex gap-2 items-center">
        <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {d.page}</span>
        <button className="btn btn-sm" disabled={page * d.size >= d.total} onClick={() => setPage(page + 1)}>Next</button></div></div>}
    </>)}</Async></Card>
  );
}

export default function Users() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('pending');
  const [modal, setModal] = useState(null); // {type:'create'|'edit'|'approve'|'password', user}
  const [confirm, Confirm] = useConfirm();
  const q = useFetch(async () => { const [users, meta] = await Promise.all([get('/users'), get('/users/permissions')]); return { users, meta }; });

  const setActive = async (u, is_active) => {
    if (!is_active && !(await confirm('Disable this account?', `${u.full_name} will be signed out immediately and cannot sign in until re-enabled.`, 'Disable'))) return;
    try { await put(`/users/${u.id}`, { is_active }); toast.success(is_active ? 'Account enabled' : 'Account disabled'); q.reload(); } catch (e) { toast.error(e.friendly); }
  };
  const reject = async (u) => {
    if (!(await confirm('Reject this request?', `${u.full_name} will not be able to sign in.`, 'Reject'))) return;
    try { await post(`/users/${u.id}/reject`); toast.success('Request rejected'); q.reload(); } catch (e) { toast.error(e.friendly); }
  };
  const canTouch = (u) => me.role === 'admin' || u.role !== 'admin';

  return (
    <>
      <PageHeader title="Users & access" subtitle="Approve sign-up requests, set roles and decide exactly what each person can do"
        actions={<button className="btn btn-primary" onClick={() => setModal({ type: 'create' })}><Plus size={15} />Add user</button>} />
      <Async q={q}>{({ users, meta }) => {
        const pending = users.filter((u) => u.approval_status === 'pending');
        const rest = users.filter((u) => u.approval_status !== 'pending');
        const roleTone = { admin: 'bad', supervisor: 'info', viewer: 'neutral', employee: 'ok' };
        const cols = [
          { key: 'full_name', label: 'User', render: (u) => <div><div className="font-medium">{u.full_name}</div><div className="text-xs text-muted">{u.email}</div></div> },
          { key: 'role', label: 'Role', render: (u) => <Tone tone={roleTone[u.role]}>{roleLabel(u.role)}</Tone> },
          { key: 'access', label: 'Access', sortable: false, render: (u) => u.role === 'admin' ? 'Full access' : u.role === 'employee' ? 'Driver app' : `${u.effective_permissions.length} permission${u.effective_permissions.length === 1 ? '' : 's'}` },
          { key: 'is_active', label: 'Status', render: (u) => u.approval_status === 'rejected' ? <Tone tone="bad">Rejected</Tone> : <Tone tone={u.is_active ? 'ok' : 'neutral'}>{u.is_active ? 'Active' : 'Disabled'}</Tone> },
          { key: 'last_login_at', label: 'Last sign-in', render: (u) => (u.last_login_at ? ago(u.last_login_at) : 'Never') },
          { key: 'act', label: '', sortable: false, render: (u) => !canTouch(u) || u.id === me.id ? <span className="text-xs text-muted">{u.id === me.id ? 'You' : 'Admin only'}</span> : (
            <div className="flex gap-1">
              <button className="btn btn-sm" aria-label={`Edit ${u.full_name}`} onClick={() => setModal({ type: 'edit', user: u })}><Pencil size={13} /></button>
              <button className="btn btn-sm" aria-label={`Set password for ${u.full_name}`} onClick={() => setModal({ type: 'password', user: u })}><KeyRound size={13} /></button>
              {u.approval_status === 'approved' && (u.is_active ? <button className="btn btn-sm" aria-label={`Disable ${u.full_name}`} onClick={() => setActive(u, false)}><UserX size={13} /></button>
                : <button className="btn btn-sm" aria-label={`Enable ${u.full_name}`} onClick={() => setActive(u, true)}><UserCheck size={13} /></button>)}
            </div>) },
        ];
        return (<>
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'pending', label: 'Access requests', count: pending.length }, { value: 'all', label: 'All users', count: rest.length }, { value: 'audit', label: 'Audit log' }]} />
          {tab === 'pending' ? (
            <Card>{pending.length === 0 ? <Empty title="No pending requests" hint="People who use “Request access” on the sign-in page show up here." /> : pending.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center gap-3 py-3 border-b border-line/60 last:border-0">
                <div className="flex-1 min-w-[200px]"><div className="font-medium">{u.full_name}</div><div className="text-sm text-muted">{u.email}{u.phone ? ` · ${u.phone}` : ''}</div><div className="text-xs text-muted">Requested {fmtDateTime(u.created_at)}</div></div>
                <button className="btn btn-primary" onClick={() => setModal({ type: 'approve', user: u })}><Check size={15} />Review & approve</button>
                <button className="btn" onClick={() => reject(u)}><X size={15} />Reject</button>
              </div>))}</Card>
          ) : tab === 'audit' ? <AuditTab /> : <Card><DataTable columns={cols} rows={rest} /></Card>}

          <Modal open={!!modal && ['create', 'edit', 'approve'].includes(modal.type)} wide title={modal?.type === 'create' ? 'Add user' : modal?.type === 'approve' ? 'Approve access request' : `Edit ${modal?.user?.full_name}`} onClose={() => setModal(null)}>
            {modal && ['create', 'edit', 'approve'].includes(modal.type) && <UserForm user={modal.user} data={meta} actor={me} approving={modal.type === 'approve'} onDone={q.reload} onClose={() => setModal(null)} />}</Modal>
          <Modal open={modal?.type === 'password'} title="Set password" onClose={() => setModal(null)}>{modal?.type === 'password' && <PasswordForm user={modal.user} onClose={() => setModal(null)} />}</Modal>
          {Confirm}
        </>);
      }}</Async>
    </>
  );
}
