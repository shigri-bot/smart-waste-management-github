import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil, Plus, UserX } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { del, get, post, put } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import DataTable from '../../components/DataTable';
import { Async, Card, FormError, Input, Modal, PageHeader, Select, Tone, useConfirm, useForm, Empty } from '../../components/Ui';
import { cap, fmtDateTime } from '../../utils/format';

const statusTone = { active: 'ok', inactive: 'neutral', on_leave: 'warn' };
const BLANK = { full_name: '', email: '', password: '', phone: '', employee_code: '', address: '', shift: 'morning', vehicle_id: '', status: 'active' };

function EmployeeForm({ emp, vehicles, onDone, onClose }) {
  const toast = useToast();
  const f = useForm(emp ? { ...BLANK, ...emp, password: '' } : BLANK);
  const save = f.submit(async (v) => {
    const body = { full_name: v.full_name, email: v.email, phone: v.phone || null, employee_code: v.employee_code, address: v.address || null, shift: v.shift,
      vehicle_id: v.vehicle_id || null, status: v.status, ...(v.password ? { password: v.password } : {}) };
    if (emp) await put(`/employees/${emp.id}`, body); else await post('/employees', body);
    toast.success(emp ? 'Employee updated' : 'Employee added'); onDone(); onClose();
  });
  return (
    <form onSubmit={save}>
      <div className="grid sm:grid-cols-2 gap-x-4">
        <Input label="Full name" required {...f.bind('full_name')} /><Input label="Employee ID" required {...f.bind('employee_code')} />
        <Input label="Email" type="email" required {...f.bind('email')} /><Input label="Phone" placeholder="+923001234567" {...f.bind('phone')} />
        <Input label={emp ? 'New password (optional)' : 'Password'} type="password" minLength={8} required={!emp} hint="At least 8 characters" {...f.bind('password')} />
        <Select label="Shift" {...f.bind('shift')}><option value="morning">Morning</option><option value="evening">Evening</option><option value="night">Night</option></Select>
        <Select label="Assigned vehicle" {...f.bind('vehicle_id')}><option value="">None</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_number}</option>)}</Select>
        <Select label="Employment status" {...f.bind('status')}><option value="active">Active</option><option value="on_leave">On leave</option><option value="inactive">Inactive</option></Select>
        <div className="sm:col-span-2"><Input label="Address" {...f.bind('address')} /></div>
      </div>
      <FormError error={f.err} />
      <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Save employee</button></div>
    </form>
  );
}

export function Employees() {
  const { can } = useAuth(); const manage = can('employees.manage');
  const nav = useNavigate(); const toast = useToast();
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [status, setStatus] = useState('');
  const [edit, setEdit] = useState(undefined);
  const [confirm, Confirm] = useConfirm();
  const vq = useFetch(() => get('/vehicles').catch(() => []));
  const q = useFetch(() => get('/employees', { page, size: 10, q: search || undefined, status: status || undefined }), [page, search, status]);
  const remove = async (e) => {
    if (!(await confirm('Deactivate employee?', `${e.full_name} will no longer be able to sign in. Collection history is kept.`, 'Deactivate'))) return;
    try { await del(`/employees/${e.id}`); toast.success('Employee deactivated'); q.reload(); } catch (x) { toast.error(x.friendly); }
  };
  const cols = [
    { key: 'employee_code', label: 'ID' }, { key: 'full_name', label: 'Name', render: (e) => <div><div className="font-medium">{e.full_name}</div><div className="text-xs text-muted">{e.email}</div></div> },
    { key: 'phone', label: 'Phone' }, { key: 'shift', label: 'Shift', render: (e) => cap(e.shift) }, { key: 'reg_number', label: 'Vehicle' },
    { key: 'collected_count', label: 'Collected' }, { key: 'status', label: 'Status', render: (e) => <Tone tone={statusTone[e.status]}>{cap(e.status)}</Tone> },
    { key: 'act', label: '', sortable: false, render: (e) => !manage ? null : (<div className="flex gap-1" onClick={(ev) => ev.stopPropagation()}>
      <button className="btn btn-sm" onClick={() => setEdit(e)} aria-label={`Edit ${e.full_name}`}><Pencil size={13} /></button>
      {e.status !== 'inactive' && <button className="btn btn-sm" onClick={() => remove(e)} aria-label={`Deactivate ${e.full_name}`}><UserX size={13} /></button>}</div>) },
  ];
  return (
    <>
      <PageHeader title="Employees" subtitle="Drivers and collection staff" actions={manage && <button className="btn btn-primary" onClick={() => setEdit(null)}><Plus size={15} />Add employee</button>} />
      <Card>
        <div className="flex flex-wrap gap-3 mb-4">
          <input className="input max-w-xs" placeholder="Search name, email, ID" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search employees" />
          <select className="input max-w-[160px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter status"><option value="">All statuses</option><option value="active">Active</option><option value="on_leave">On leave</option><option value="inactive">Inactive</option></select>
        </div>
        <Async q={q}>{(d) => (<>
          <DataTable columns={cols} rows={d.items} pageSize={100} onRowClick={(e) => nav(`/admin/employees/${e.id}`)} empty={<Empty title="No employees match" />} />
          {d.total > d.size && <div className="flex items-center justify-between pt-3 text-sm text-muted"><span>{d.total} employees</span><div className="flex gap-2 items-center">
            <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {d.page}</span>
            <button className="btn btn-sm" disabled={page * d.size >= d.total} onClick={() => setPage(page + 1)}>Next</button></div></div>}
        </>)}</Async>
      </Card>
      <Modal open={edit !== undefined} title={edit ? `Edit ${edit.full_name}` : 'Add employee'} wide onClose={() => setEdit(undefined)}>
        {edit !== undefined && <EmployeeForm emp={edit} vehicles={vq.data || []} onDone={q.reload} onClose={() => setEdit(undefined)} />}</Modal>
      {Confirm}
    </>
  );
}

export function EmployeeDetails() {
  const { id } = useParams();
  const q = useFetch(() => get(`/employees/${id}`), [id]);
  return (
    <Async q={q}>{(e) => (<>
      <PageHeader title={e.full_name} subtitle={`${e.employee_code} · ${cap(e.shift)} shift`} actions={<Link className="btn" to="/admin/employees">Back</Link>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Profile">{[['Email', e.email], ['Phone', e.phone || '—'], ['Address', e.address || '—'], ['Vehicle', e.reg_number || 'None'], ['Status', cap(e.status)]].map(([k, v]) => (
          <div key={k} className="flex justify-between py-1.5 border-b border-line/60 text-sm"><span className="text-muted">{k}</span><span>{v}</span></div>))}</Card>
        <Card title="Performance"><div className="grid grid-cols-2 gap-3 text-center"><div><div className="font-display text-3xl font-bold">{e.collected_count}</div><div className="text-xs text-muted">Collected</div></div>
          <div><div className="font-display text-3xl font-bold">{e.failed_count}</div><div className="text-xs text-muted">Failed</div></div></div></Card>
        <Card title="Recent collections" className="lg:col-span-3">
          {e.history.length === 0 ? <Empty title="No collections yet" /> : <DataTable pageSize={8} columns={[{ key: 'bin_code', label: 'Bin' }, { key: 'bin_name', label: 'Name' }, { key: 'status', label: 'Status', render: (r) => <Tone tone={r.status === 'collected' ? 'ok' : r.status === 'failed' ? 'bad' : 'neutral'}>{cap(r.status)}</Tone> }, { key: 'collected_at', label: 'When', render: (r) => fmtDateTime(r.collected_at || r.created_at) }, { key: 'notes', label: 'Notes' }]} rows={e.history} />}
        </Card>
      </div></>)}</Async>
  );
}
