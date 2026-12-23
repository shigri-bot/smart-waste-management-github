import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { del, get, post, put } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useSocketEvent } from '../../context/SocketContext';
import DataTable from '../../components/DataTable';
import MapView from '../../components/MapView';
import { Async, Card, Empty, FormError, Input, Modal, PageHeader, Select, Tone, useConfirm, useForm } from '../../components/Ui';
import { ago, cap, fmtDateTime } from '../../utils/format';
import { sourceOf } from '../../utils/tracking';

const TONE = { available: 'ok', assigned: 'info', on_route: 'warn', maintenance: 'bad', inactive: 'neutral' };
const BLANK = { reg_number: '', vehicle_type: 'Compactor truck', capacity_liters: 6000, status: 'available', notes: '' };
export const Position = ({ v }) => v.last_lat == null ? <span className="text-muted">No position</span>
  : <span className="inline-flex items-center gap-2">{ago(v.last_location_at)}<Tone tone={sourceOf(v.location_source).tone}>{sourceOf(v.location_source).label}</Tone></span>;

function VehicleForm({ veh, onDone, onClose }) {
  const toast = useToast();
  const f = useForm(veh ? { ...BLANK, ...veh, notes: veh.notes || '' } : BLANK);
  const save = f.submit(async (v) => {
    const body = { reg_number: v.reg_number, vehicle_type: v.vehicle_type, capacity_liters: Number(v.capacity_liters), status: v.status, notes: v.notes || null };
    if (veh) await put(`/vehicles/${veh.id}`, body); else await post('/vehicles', body);
    toast.success(veh ? 'Vehicle updated' : 'Vehicle registered'); onDone(); onClose();
  });
  return (
    <form onSubmit={save}>
      <Input label="Registration number" required {...f.bind('reg_number')} /><Input label="Vehicle type" required {...f.bind('vehicle_type')} />
      <Input label="Capacity (liters)" type="number" min="1" required {...f.bind('capacity_liters')} />
      <Select label="Status" {...f.bind('status')}>{['available', 'assigned', 'on_route', 'maintenance', 'inactive'].map((s) => <option key={s} value={s}>{cap(s)}</option>)}</Select>
      <Input label="Notes" {...f.bind('notes')} /><FormError error={f.err} />
      <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Save vehicle</button></div>
    </form>
  );
}

export function Vehicles() {
  const { can } = useAuth(); const manage = can('vehicles.manage');
  const nav = useNavigate(); const toast = useToast();
  const [edit, setEdit] = useState(undefined);
  const [confirm, Confirm] = useConfirm();
  const q = useFetch(() => get('/vehicles'));
  useSocketEvent('vehicle:update', () => q.reload());
  const simulate = async (v) => { try { await post(`/vehicles/${v.id}/simulate-location`); toast.info('Position simulated (labelled “Simulated”).'); q.reload(); } catch (e) { toast.error(e.friendly); } };
  const remove = async (v) => { if (await confirm('Deactivate vehicle?', `${v.reg_number} will be set to inactive and excluded from routing.`, 'Deactivate')) { try { await del(`/vehicles/${v.id}`); q.reload(); } catch (e) { toast.error(e.friendly); } } };
  const cols = [
    { key: 'reg_number', label: 'Registration' }, { key: 'vehicle_type', label: 'Type' }, { key: 'capacity_liters', label: 'Capacity (L)' },
    { key: 'status', label: 'Status', render: (v) => <Tone tone={TONE[v.status]}>{cap(v.status)}</Tone> }, { key: 'driver_name', label: 'Driver' },
    { key: 'pos', label: 'Last position', sortable: false, render: (v) => <Position v={v} /> },
    { key: 'act', label: '', sortable: false, render: (v) => !manage ? null : (<div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
      <button className="btn btn-sm" title="Simulate position (demo)" onClick={() => simulate(v)} aria-label={`Simulate position for ${v.reg_number}`}><MapPin size={13} /></button>
      <button className="btn btn-sm" onClick={() => setEdit(v)} aria-label={`Edit ${v.reg_number}`}><Pencil size={13} /></button>
      {v.status !== 'inactive' && <button className="btn btn-sm" onClick={() => remove(v)} aria-label={`Deactivate ${v.reg_number}`}><Trash2 size={13} /></button>}</div>) },
  ];
  return (
    <>
      <PageHeader title="Vehicles" subtitle="Real positions come from GPS trackers (HARDWARE) or driver phones; the pin button creates a labelled simulated position"
        actions={manage && <button className="btn btn-primary" onClick={() => setEdit(null)}><Plus size={15} />Add vehicle</button>} />
      <Card><Async q={q}>{(rows) => <DataTable columns={cols} rows={rows} onRowClick={(v) => nav(`/admin/vehicles/${v.id}`)} />}</Async></Card>
      <Modal open={edit !== undefined} title={edit ? `Edit ${edit.reg_number}` : 'Add vehicle'} onClose={() => setEdit(undefined)}>
        {edit !== undefined && <VehicleForm veh={edit} onDone={q.reload} onClose={() => setEdit(undefined)} />}</Modal>
      {Confirm}
    </>
  );
}

function MaintenanceForm({ vehicleId, onDone, onClose }) {
  const toast = useToast();
  const f = useForm({ kind: 'service', description: '', cost: '', performed_on: new Date().toISOString().slice(0, 10), next_due_on: '', set_status: '' });
  const save = f.submit(async (v) => {
    await post(`/vehicles/${vehicleId}/maintenance`, { kind: v.kind, description: v.description, cost: v.cost === '' ? 0 : Number(v.cost), performed_on: v.performed_on,
      next_due_on: v.next_due_on || null, ...(v.set_status ? { set_status: v.set_status } : {}) });
    toast.success('Maintenance recorded'); onDone(); onClose();
  });
  return (
    <form onSubmit={save}>
      <Select label="Type" {...f.bind('kind')}><option value="service">Service</option><option value="repair">Repair</option><option value="inspection">Inspection</option><option value="other">Other</option></Select>
      <Input label="What was done" required minLength={3} {...f.bind('description')} />
      <div className="grid grid-cols-2 gap-x-4"><Input label="Date" type="date" required {...f.bind('performed_on')} /><Input label="Next due (optional)" type="date" {...f.bind('next_due_on')} /></div>
      <Input label="Cost (PKR)" type="number" min="0" {...f.bind('cost')} />
      <Select label="Change vehicle status" {...f.bind('set_status')}><option value="">Keep current status</option><option value="maintenance">Put in maintenance</option><option value="available">Return to service (available)</option></Select>
      <FormError error={f.err} />
      <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Save record</button></div>
    </form>
  );
}

export function VehicleDetails() {
  const { id } = useParams();
  const { can } = useAuth();
  const [maintOpen, setMaintOpen] = useState(false);
  const q = useFetch(() => get(`/vehicles/${id}`), [id]);
  const m = useFetch(() => get(`/vehicles/${id}/maintenance`), [id]);
  return (
    <Async q={q}>{(v) => (<>
      <PageHeader title={v.reg_number} subtitle={`${v.vehicle_type} · ${v.capacity_liters} L`} actions={<Link className="btn" to="/admin/vehicles">Back</Link>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Details">{[['Status', cap(v.status)], ['Driver', v.driver_name || 'Unassigned'], ['Routes on record', v.route_count], ['Notes', v.notes || '—']].map(([k, x]) => (
          <div key={k} className="flex justify-between py-1.5 border-b border-line/60 text-sm"><span className="text-muted">{k}</span><span>{x}</span></div>))}
          <div className="flex justify-between py-1.5 text-sm"><span className="text-muted">Last position</span><Position v={v} /></div></Card>
        <Card title="Position">{v.last_lat == null ? <Empty title="No position reported" /> : <MapView vehicles={[v]} height={240} />}</Card>
        <Card title="Maintenance history" className="lg:col-span-2" action={can('vehicles.manage') && <button className="btn btn-sm" onClick={() => setMaintOpen(true)}><Plus size={13} />Record</button>}>
          {!m.data || m.data.length === 0 ? <Empty title="No maintenance recorded" hint="Services, repairs and inspections you record here form the vehicle’s history." /> :
            <DataTable pageSize={8} rows={m.data} columns={[{ key: 'performed_on', label: 'Date' }, { key: 'kind', label: 'Type', render: (r) => cap(r.kind) }, { key: 'description', label: 'Work done' },
              { key: 'cost', label: 'Cost (PKR)', render: (r) => Number(r.cost || 0).toLocaleString() }, { key: 'next_due_on', label: 'Next due' }, { key: 'recorded_by', label: 'Recorded by' }]} />}
        </Card>
        <Card title="Route history" className="lg:col-span-2">{v.history.length === 0 ? <Empty title="No routes yet" /> :
          <DataTable pageSize={8} rows={v.history} columns={[{ key: 'name', label: 'Route' }, { key: 'status', label: 'Status', render: (r) => cap(r.status) }, { key: 'total_distance_km', label: 'Planned km (est.)' }, { key: 'created_at', label: 'Created', render: (r) => fmtDateTime(r.created_at) }]} />}</Card>
      </div>
      <Modal open={maintOpen} title="Record maintenance" onClose={() => setMaintOpen(false)}><MaintenanceForm vehicleId={id} onDone={() => { m.reload(); q.reload(); }} onClose={() => setMaintOpen(false)} /></Modal></>)}</Async>
  );
}
