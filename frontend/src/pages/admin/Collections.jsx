import { useState } from 'react';
import { CalendarClock, Plus, XCircle } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { del, get, post, put } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useSocketEvent } from '../../context/SocketContext';
import DataTable from '../../components/DataTable';
import { Async, Card, Empty, FormError, Input, Modal, PageHeader, Select, Tone, useConfirm, useForm } from '../../components/Ui';
import { cap, fmtDateTime } from '../../utils/format';

export const COLL_TONE = { collected: 'ok', failed: 'bad', in_progress: 'warn', assigned: 'info', pending: 'neutral', rescheduled: 'neutral' };
const STATUSES = ['pending', 'assigned', 'in_progress', 'collected', 'failed', 'rescheduled'];

function NewTask({ lists, onDone, onClose }) {
  const toast = useToast();
  const f = useForm({ bin_id: '', employee_id: '', vehicle_id: '', scheduled_for: '', notes: '' });
  const save = f.submit(async (v) => {
    await post('/collections', { bin_id: v.bin_id, employee_id: v.employee_id || null, vehicle_id: v.vehicle_id || null, scheduled_for: v.scheduled_for || null, notes: v.notes || null });
    toast.success(v.employee_id ? 'Task created and sent to the driver' : 'Task created'); onDone(); onClose();
  });
  return (
    <form onSubmit={save}>
      <Select label="Bin" required {...f.bind('bin_id')}><option value="">Select a bin</option>{lists.bins.map((b) => <option key={b.id} value={b.id}>{b.bin_code} · {b.name} ({b.waste_level == null ? 'no reading' : `${Number(b.waste_level).toFixed(0)}%`})</option>)}</Select>
      <Select label="Driver" hint="Leave empty to keep the task unassigned" {...f.bind('employee_id')}><option value="">Unassigned</option>{lists.employees.filter((e) => e.status === 'active').map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</Select>
      <Select label="Vehicle (optional)" {...f.bind('vehicle_id')}><option value="">Driver’s own vehicle</option>{lists.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_number}</option>)}</Select>
      <Input label="Planned date (optional)" type="date" {...f.bind('scheduled_for')} />
      <Input label="Notes" {...f.bind('notes')} /><FormError error={f.err} />
      <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy || !f.v.bin_id}>Create task</button></div>
    </form>
  );
}
function Resched({ task, onDone, onClose }) {
  const toast = useToast();
  const f = useForm({ date: new Date(Date.now() + 86400000).toISOString().slice(0, 10), notes: '' });
  const go = f.submit(async (v) => { await put(`/collections/${task.id}/reschedule`, { date: v.date, notes: v.notes || null }); toast.success('Rescheduled: a new task was created'); onDone(); onClose(); });
  return (<form onSubmit={go}><p className="text-sm mb-3">Reschedule the task for <strong>{task.bin_name}</strong>. The current task is closed as “rescheduled” and a new one is created.</p>
    <Input label="New date" type="date" required {...f.bind('date')} /><Input label="Reason (optional)" {...f.bind('notes')} /><FormError error={f.err} />
    <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Reschedule</button></div></form>);
}

export default function Collections() {
  const { can } = useAuth(); const manage = can('collections.manage');
  const toast = useToast();
  const [status, setStatus] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [modal, setModal] = useState(null);
  const [confirm, Confirm] = useConfirm();
  const q = useFetch(() => get('/collections', { status: status || undefined, from: from || undefined, to: to || undefined }), [status, from, to]);
  const lists = useFetch(async () => manage ? ({ bins: await get('/bins', { active: true }).catch(() => []), employees: (await get('/employees', { size: 100 }).catch(() => ({ items: [] }))).items, vehicles: await get('/vehicles').catch(() => []) }) : null, [manage]);
  useSocketEvent('collection:update', () => q.reload());
  const cancel = async (t) => { if (await confirm('Cancel this task?', `The task for ${t.bin_name} will be closed.`, 'Cancel task')) { try { await del(`/collections/${t.id}`); toast.success('Task cancelled'); q.reload(); } catch (e) { toast.error(e.friendly); } } };
  const oneOff = (r) => !r.route_id && ['pending', 'assigned', 'in_progress'].includes(r.status);
  return (
    <>
      <PageHeader title="Waste collection" subtitle="Every pickup recorded by drivers, plus one-off tasks you create"
        actions={manage && <button className="btn btn-primary" onClick={() => setModal({ type: 'new' })}><Plus size={15} />New task</button>} />
      <Card>
        <div className="flex flex-wrap gap-3 mb-4">
          <select className="input max-w-[170px]" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select>
          <input className="input max-w-[160px]" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
          <input className="input max-w-[160px]" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
        </div>
        <Async q={q}>{(rows) => <DataTable rows={rows} empty={<Empty title="No collections match" hint="Collections are created when a route is assigned to a driver or when you add a task." />} columns={[
          { key: 'bin_code', label: 'Bin', render: (r) => <div><div className="font-medium">{r.bin_name}</div><div className="text-xs text-muted">{r.bin_code}</div></div> },
          { key: 'status', label: 'Status', render: (r) => <Tone tone={COLL_TONE[r.status]}>{cap(r.status)}</Tone> },
          { key: 'type', label: 'Type', sortable: false, render: (r) => (r.route_id ? 'Route stop' : 'One-off') },
          { key: 'employee_name', label: 'Employee' }, { key: 'reg_number', label: 'Vehicle' },
          { key: 'scheduled_for', label: 'Planned', render: (r) => r.rescheduled_to ? `→ ${r.rescheduled_to}` : (r.scheduled_for || '—') },
          { key: 'level_before', label: 'Level before', render: (r) => (r.level_before == null ? '—' : `${Number(r.level_before).toFixed(0)}%`) },
          { key: 'collected_at', label: 'Completed', render: (r) => fmtDateTime(r.collected_at) }, { key: 'notes', label: 'Notes' },
          { key: 'act', label: '', sortable: false, render: (r) => !manage || !oneOff(r) ? null : (<div className="flex gap-1">
            <button className="btn btn-sm" aria-label="Reschedule" onClick={() => setModal({ type: 'resched', task: r })}><CalendarClock size={13} /></button>
            <button className="btn btn-sm" aria-label="Cancel task" onClick={() => cancel(r)}><XCircle size={13} /></button></div>) }]} />}</Async>
      </Card>
      <Modal open={modal?.type === 'new'} title="New collection task" onClose={() => setModal(null)}>{modal?.type === 'new' && lists.data && <NewTask lists={lists.data} onDone={q.reload} onClose={() => setModal(null)} />}</Modal>
      <Modal open={modal?.type === 'resched'} title="Reschedule task" onClose={() => setModal(null)}>{modal?.type === 'resched' && <Resched task={modal.task} onDone={q.reload} onClose={() => setModal(null)} />}</Modal>
      {Confirm}
    </>
  );
}
