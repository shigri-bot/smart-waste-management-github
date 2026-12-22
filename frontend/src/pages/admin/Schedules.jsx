import { useState } from 'react';
import { Pencil, Plus, Trash2, Wand2 } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { del, get, post, put } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import { Async, Card, Empty, FormError, Input, Modal, PageHeader, Select, Tone, useConfirm, useForm } from '../../components/Ui';
import { fmtDate, hoursLabel } from '../../utils/format';

function ScheduleForm({ item, lists, preset, onDone, onClose }) {
  const toast = useToast();
  const f = useForm(item ? { ...item, collection_date: String(item.collection_date).slice(0, 10) } : { collection_date: new Date().toISOString().slice(0, 10), time_slot_id: '', employee_id: '', vehicle_id: '', route_id: '', notes: '', ...preset });
  const save = f.submit(async (v) => {
    const n = (x) => (x === '' || x == null ? null : String(x));
    const body = { collection_date: v.collection_date, time_slot_id: n(v.time_slot_id), employee_id: n(v.employee_id), vehicle_id: n(v.vehicle_id), route_id: n(v.route_id), notes: v.notes || null };
    if (item) await put(`/schedules/${item.id}`, body); else await post('/schedules', body);
    toast.success('Schedule saved'); onDone(); onClose();
  });
  return (
    <form onSubmit={save}>
      <Input label="Collection date" type="date" required {...f.bind('collection_date')} />
      <Select label="Time slot" {...f.bind('time_slot_id')}><option value="">Not set</option>{lists.slots.map((s) => <option key={s.id} value={s.id}>{s.label} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})</option>)}</Select>
      <Select label="Employee" {...f.bind('employee_id')}><option value="">Unassigned</option>{lists.employees.filter((e) => e.status === 'active').map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</Select>
      <Select label="Vehicle" {...f.bind('vehicle_id')}><option value="">Unassigned</option>{lists.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_number}</option>)}</Select>
      <Select label="Route" {...f.bind('route_id')}><option value="">None</option>{lists.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
      <Input label="Notes" {...f.bind('notes')} /><FormError error={f.err} />
      <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Save schedule</button></div>
    </form>
  );
}

export default function Schedules() {
  const { can } = useAuth(); const manage = can('schedules.manage');
  const toast = useToast();
  const [edit, setEdit] = useState(undefined);
  const [preset, setPreset] = useState(null);
  const [slotOpen, setSlotOpen] = useState(false);
  const [confirm, Confirm] = useConfirm();
  const q = useFetch(async () => {
    const [schedules, slots, rec, emps, vehicles, routes] = await Promise.all([get('/schedules'), get('/schedules/time-slots'), get('/schedules/recommendations'), get('/employees', { size: 100 }).catch(() => ({ items: [] })), get('/vehicles').catch(() => []), get('/routes').catch(() => [])]);
    return { schedules, slots, rec, employees: emps.items, vehicles, routes };
  });
  const slotForm = useForm({ label: '', start_time: '08:00', end_time: '12:00' });
  const addSlot = slotForm.submit(async (v) => { await post('/schedules/time-slots', v); toast.success('Time slot added'); setSlotOpen(false); q.reload(); });
  const remove = async (s) => { if (await confirm('Delete schedule?', `The ${fmtDate(s.collection_date)} schedule will be removed.`, 'Delete')) { try { await del(`/schedules/${s.id}`); q.reload(); } catch (e) { toast.error(e.friendly); } } };
  return (
    <>
      <PageHeader title="Collection schedules" subtitle="Plan who collects when" actions={manage && <><button className="btn" onClick={() => setSlotOpen(true)}>Add time slot</button><button className="btn btn-primary" onClick={() => { setPreset(null); setEdit(null); }}><Plus size={15} />New schedule</button></>} />
      <Async q={q}>{(d) => (
        <div className="space-y-4">
          <Card title="Suggested from AI predictions">
            {d.rec.length === 0 ? <Empty title="No bins are predicted to fill within 12 hours" hint="Suggestions appear after predictions are run." /> : (
              <table className="w-full"><tbody>{d.rec.map((r) => (
                <tr key={r.bin_id}><td className="td font-medium">{r.name}</td><td className="td">Full in ≈{hoursLabel(r.hours_until_full)}</td>
                  <td className="td"><Tone tone={r.method === 'ml_model' ? 'ok' : 'warn'}>{r.method === 'ml_model' ? 'Model' : 'Baseline'}</Tone></td>
                  <td className="td">{fmtDate(r.suggested_date)}{r.suggested_slot ? ` · ${r.suggested_slot}` : ''}</td>
                  <td className="td">{manage && <button className="btn btn-sm" onClick={() => { setPreset({ collection_date: r.suggested_date, time_slot_id: r.suggested_slot_id || '', notes: `Collect ${r.name} (${r.bin_code}) before predicted full` }); setEdit(null); }}><Wand2 size={13} />Schedule</button>}</td></tr>))}</tbody></table>)}
          </Card>
          <Card title="All schedules">
            <DataTable rows={d.schedules} empty={<Empty title="No schedules yet" />} columns={[
              { key: 'collection_date', label: 'Date', render: (s) => fmtDate(s.collection_date) }, { key: 'slot_label', label: 'Slot', render: (s) => (s.slot_label ? `${s.slot_label} (${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)})` : '—') },
              { key: 'employee_name', label: 'Employee' }, { key: 'reg_number', label: 'Vehicle' }, { key: 'route_name', label: 'Route' }, { key: 'notes', label: 'Notes' },
              { key: 'act', label: '', sortable: false, render: (s) => !manage ? null : (<div className="flex gap-1"><button className="btn btn-sm" aria-label="Edit schedule" onClick={() => { setPreset(null); setEdit(s); }}><Pencil size={13} /></button><button className="btn btn-sm" aria-label="Delete schedule" onClick={() => remove(s)}><Trash2 size={13} /></button></div>) }]} />
          </Card>
          <Modal open={edit !== undefined} title={edit ? 'Edit schedule' : 'New schedule'} onClose={() => setEdit(undefined)}>
            {edit !== undefined && <ScheduleForm item={edit} lists={d} preset={preset} onDone={q.reload} onClose={() => setEdit(undefined)} />}</Modal>
        </div>)}</Async>
      <Modal open={slotOpen} title="Add time slot" onClose={() => setSlotOpen(false)}>
        <form onSubmit={addSlot}><Input label="Label" required {...slotForm.bind('label')} /><Input label="Start" type="time" required {...slotForm.bind('start_time')} /><Input label="End" type="time" required {...slotForm.bind('end_time')} />
          <FormError error={slotForm.err} /><div className="flex justify-end gap-2"><button type="button" className="btn" onClick={() => setSlotOpen(false)}>Cancel</button><button className="btn btn-primary">Add slot</button></div></form></Modal>
      {Confirm}
    </>
  );
}
