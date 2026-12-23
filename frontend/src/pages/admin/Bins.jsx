import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { del, get, post, put } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useSocketEvent } from '../../context/SocketContext';
import DataTable from '../../components/DataTable';
import { Async, Card, FormError, Input, Modal, PageHeader, SimTag, StatusBadge, useConfirm, useForm, Tone } from '../../components/Ui';
import { STATUS_LABEL, STATUS_ORDER, ago } from '../../utils/format';

const BLANK = { bin_code: '', name: '', location_text: '', latitude: '', longitude: '', capacity_liters: 240, empty_distance_cm: 100, full_distance_cm: 0,
  warning_threshold: 75, full_threshold: 90, critical_threshold: 95, device_id: '' };

function BinForm({ bin, onDone, onClose }) {
  const toast = useToast();
  const f = useForm(bin ? { ...BLANK, ...bin, device_id: bin.device_id || '' } : BLANK);
  const [key, setKey] = useState(null);
  const save = f.submit(async (v) => {
    const body = { ...v, device_id: v.device_id || null, location_text: v.location_text || null };
    delete body.id; delete body.status; delete body.waste_level;
    const r = bin ? await put(`/bins/${bin.id}`, body) : await post('/bins', body);
    toast.success(bin ? 'Bin updated' : 'Bin registered');
    if (r.device_api_key) setKey({ id: v.device_id, key: r.device_api_key }); else { onDone(); onClose(); }
  });
  // Nominatim: one request per click, never as-you-type.
  const lookup = async () => {
    try {
      const [hit] = await get('/geo/search', { q: f.v.location_text });
      if (!hit) return toast.error('No match. Enter the coordinates manually.');
      f.setV((v) => ({ ...v, latitude: hit.lat, longitude: hit.lng }));
      return toast.info(`Found: ${hit.name} (© OpenStreetMap contributors). Check it is the right spot.`);
    } catch (e) { return toast.error(e.friendly); }
  };
  if (key) return (
    <div><p className="text-sm mb-2">Device <strong>{key.id}</strong> was created. Copy its key into the ESP32 <code>config.h</code> now — it is shown only once.</p>
      <code className="block p-3 rounded bg-tint break-all text-sm select-all">{key.key}</code>
      <div className="flex justify-end mt-4"><button className="btn btn-primary" onClick={() => { onDone(); onClose(); }}>Done</button></div></div>
  );
  return (
    <form onSubmit={save}>
      <div className="grid sm:grid-cols-2 gap-x-4">
        <Input label="Bin ID" required {...f.bind('bin_code')} /><Input label="Name" required {...f.bind('name')} />
        <div className="sm:col-span-2"><Input label="Location / address" {...f.bind('location_text')} />
          <button type="button" className="btn btn-sm mb-3" disabled={(f.v.location_text || '').length < 3} onClick={lookup}>Find coordinates from address</button></div>
        <Input label="Latitude" type="number" step="any" required {...f.bind('latitude')} /><Input label="Longitude" type="number" step="any" required {...f.bind('longitude')} />
        <Input label="Capacity (liters)" type="number" min="1" {...f.bind('capacity_liters')} />
        <Input label="IoT device ID" hint="ESP32 identifier, e.g. BIN-013. A key is generated for new devices." {...f.bind('device_id')} />
        <Input label="Empty distance (cm)" type="number" step="0.1" hint="Sensor to the bottom of an empty bin" {...f.bind('empty_distance_cm')} />
        <Input label="Full distance (cm)" type="number" step="0.1" hint="Sensor to waste surface when full" {...f.bind('full_distance_cm')} />
        <Input label="Warning threshold (%)" type="number" {...f.bind('warning_threshold')} />
        <Input label="Full threshold (%)" type="number" {...f.bind('full_threshold')} />
        <Input label="Critical threshold (%)" type="number" {...f.bind('critical_threshold')} />
      </div>
      <FormError error={f.err} />
      <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>{f.busy ? 'Saving…' : 'Save bin'}</button></div>
    </form>
  );
}

export default function Bins() {
  const { can } = useAuth(); const manage = can('bins.manage');
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState(params.get('q') || '');
  const [showInactive, setShowInactive] = useState(false);
  const [edit, setEdit] = useState(undefined); // undefined closed, null = new, obj = edit
  const [confirm, Confirm] = useConfirm();
  const q = useFetch(() => get('/bins', { status: status || undefined, q: search || undefined, active: showInactive ? undefined : true }), [status, search, showInactive]);
  useSocketEvent('bin:update', () => q.reload());

  const remove = async (b) => {
    if (!(await confirm('Deactivate bin?', `${b.name} stops appearing in monitoring and routes. Its history is kept.`, 'Deactivate'))) return;
    try { await del(`/bins/${b.id}`); toast.success('Bin deactivated'); q.reload(); } catch (e) { toast.error(e.friendly); }
  };
  const cols = [
    { key: 'bin_code', label: 'Bin ID' }, { key: 'name', label: 'Name', render: (b) => <div><div className="font-medium">{b.name}</div><div className="text-xs text-muted">{b.location_text}</div></div> },
    { key: 'waste_level', label: 'Level', render: (b) => (b.waste_level == null ? '—' : `${Number(b.waste_level).toFixed(0)}%`) },
    { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status} />, sortValue: (b) => STATUS_ORDER.indexOf(b.status) },
    { key: 'device_id', label: 'Device', render: (b) => (b.device_id ? <span className="flex items-center gap-2">{b.device_id}<SimTag simulated={b.sensor_simulated} /></span> : <span className="text-muted">None</span>) },
    { key: 'last_reading_at', label: 'Last reading', render: (b) => ago(b.last_reading_at) },
    { key: 'is_active', label: 'State', render: (b) => <Tone tone={b.is_active ? 'ok' : 'neutral'}>{b.is_active ? 'Active' : 'Inactive'}</Tone> },
    { key: 'act', label: '', sortable: false, render: (b) => !manage ? null : (
      <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
        <button className="btn btn-sm" onClick={() => setEdit(b)} aria-label={`Edit ${b.name}`}><Pencil size={13} /></button>
        {b.is_active && <button className="btn btn-sm" onClick={() => remove(b)} aria-label={`Deactivate ${b.name}`}><Trash2 size={13} /></button>}
      </div>) },
  ];
  return (
    <>
      <PageHeader title="Bin management" subtitle="Register bins, calibrate sensors and set alert thresholds"
        actions={manage && <button className="btn btn-primary" onClick={() => setEdit(null)}><Plus size={15} />Add bin</button>} />
      <Card>
        <div className="flex flex-wrap gap-3 mb-4">
          <input className="input max-w-xs" placeholder="Search name, code, location" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search bins" />
          <select className="input max-w-[180px]" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />Show inactive</label>
        </div>
        <Async q={q}>{(rows) => <DataTable columns={cols} rows={rows} onRowClick={(b) => nav(`/admin/bins/${b.id}`)} />}</Async>
      </Card>
      <Modal open={edit !== undefined} title={edit ? `Edit ${edit.name}` : 'Add bin'} wide onClose={() => setEdit(undefined)}>
        {edit !== undefined && <BinForm bin={edit} onDone={q.reload} onClose={() => setEdit(undefined)} />}
      </Modal>
      {Confirm}
    </>
  );
}
