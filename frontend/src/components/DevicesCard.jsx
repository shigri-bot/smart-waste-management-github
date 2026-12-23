import { useState } from 'react';
import useFetch from '../hooks/useFetch';
import { get, post, put } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useSocketEvent } from '../context/SocketContext';
import DataTable from './DataTable';
import { Async, Card, FormError, Input, Modal, Select, SimTag, Tone, useForm } from './Ui';
import { ago, cap, fmtDateTime } from '../utils/format';

const TYPE = { bin_sensor: 'Bin sensor', gps_tracker: 'GPS tracker' };

function KeyBox({ info, onClose }) {
  return (
    <Modal open={!!info} title="Device key" onClose={onClose}>
      <p className="text-sm mb-2">Copy this key into <code>config.h</code> (or the gateway&apos;s device list) for <strong>{info?.device_id}</strong>. It is shown only once.</p>
      <code className="block p-3 rounded bg-tint break-all text-sm select-all">{info?.device_api_key}</code>
      <div className="flex justify-end mt-4"><button className="btn btn-primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

function useTargets() {
  return useFetch(async () => {
    const [bins, vehicles] = await Promise.all([get('/bins', { active: true }).catch(() => []), get('/vehicles').catch(() => [])]);
    return { bins, vehicles };
  });
}
const Target = ({ type, data, bind }) => (type === 'gps_tracker'
  ? <Select label="Assigned vehicle" {...bind('vehicle_id')}><option value="">Unassigned</option>{data?.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_number}</option>)}</Select>
  : <Select label="Assigned bin" {...bind('bin_id')}><option value="">Unassigned</option>{data?.bins.map((b) => <option key={b.id} value={b.id}>{b.bin_code} · {b.name}</option>)}</Select>);

function AddDevice({ types, onDone, onClose, setKey }) {
  const targets = useTargets();
  const f = useForm({ device_id: '', device_type: types[0], bin_id: '', vehicle_id: '', is_simulated: false });
  const save = f.submit(async (v) => {
    const tracker = v.device_type === 'gps_tracker';
    const r = await post('/sensors', { device_id: v.device_id, device_type: v.device_type, is_simulated: v.is_simulated, ...(tracker ? { vehicle_id: v.vehicle_id || null } : { bin_id: v.bin_id || null }) });
    setKey(r); onDone(); onClose();
  });
  return (
    <form onSubmit={save}>
      <Select label="Device type" {...f.bind('device_type')}>{types.map((t) => <option key={t} value={t}>{TYPE[t]}</option>)}</Select>
      <Input label="Device ID" required minLength={3} hint="Same as DEVICE_ID in the firmware, e.g. BIN-013 or GPS-VEHICLE-001" {...f.bind('device_id')} />
      <Target type={f.v.device_type} data={targets.data} bind={f.bind} />
      <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={f.v.is_simulated} onChange={(e) => f.setV((v) => ({ ...v, is_simulated: e.target.checked }))} />Simulated device (demo only; its data is labelled SIMULATED)</label>
      <FormError error={f.err} />
      <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Create device</button></div>
    </form>
  );
}

function Details({ id, canManage, onDone, onClose }) {
  const toast = useToast();
  const q = useFetch(() => get(`/sensors/${id}`), [id]);
  const targets = useTargets();
  return (
    <Modal open wide title="Device details" onClose={onClose}>
      <Async q={q}>{(d) => <DeviceDetail d={d} targets={targets.data} canManage={canManage(d.device_type)} onSaved={() => { toast.success('Assignment saved'); q.reload(); onDone(); }} />}</Async>
    </Modal>
  );
}
function DeviceDetail({ d, targets, canManage, onSaved }) {
  const f = useForm({ bin_id: d.bin_id || '', vehicle_id: d.vehicle_id || '' });
  const save = f.submit(async (v) => { await put(`/sensors/${d.id}`, d.device_type === 'gps_tracker' ? { vehicle_id: v.vehicle_id || null } : { bin_id: v.bin_id || null }); onSaved(); });
  const facts = [['Device', d.device_id], ['Type', TYPE[d.device_type]], ['Last communication', fmtDateTime(d.last_seen_at)], ['Firmware', d.firmware || '—'],
    ['Wi-Fi signal', d.rssi == null ? '—' : `${d.rssi} dBm`], ['Battery', d.battery_pct == null ? 'not reported' : `${d.battery_pct}%`],
    ['Temperature', d.temperature_c == null ? 'not reported' : `${d.temperature_c} °C`], ['Uptime', d.uptime_s == null ? '—' : `${(d.uptime_s / 3600).toFixed(1)} h`]];
  return (
    <div>
      <div className="grid sm:grid-cols-2 gap-x-6 text-sm">{facts.map(([k, v]) => <div key={k} className="flex justify-between border-b border-line/60 py-1"><span className="text-muted">{k}</span><span>{v}</span></div>)}</div>
      {canManage && <form onSubmit={save} className="mt-3"><Target type={d.device_type} data={targets} bind={f.bind} /><FormError error={f.err} /><button className="btn btn-sm btn-primary" disabled={f.busy}>Save assignment</button></form>}
      <h3 className="font-semibold mt-4 mb-1 text-sm">Connection history</h3>
      <ul className="text-sm max-h-40 overflow-auto">{d.events.length === 0 ? <li className="text-muted">No events yet</li> : d.events.map((e) => <li key={e.id} className="py-1 border-b border-line/60">{fmtDateTime(e.at)} · {cap(e.event)} {e.detail && <span className="text-muted">({e.detail})</span>}</li>)}</ul>
      <h3 className="font-semibold mt-4 mb-1 text-sm">Telemetry</h3>
      <ul className="text-sm max-h-40 overflow-auto">{d.telemetry.length === 0 ? <li className="text-muted">No telemetry yet</li> : d.telemetry.map((t) => <li key={t.id} className="py-1 border-b border-line/60">{fmtDateTime(t.at)} · {[t.rssi != null && `${t.rssi} dBm`, t.battery_pct != null && `battery ${t.battery_pct}%`, t.temperature_c != null && `${t.temperature_c} °C`, t.firmware].filter(Boolean).join(' · ')}</li>)}</ul>
    </div>
  );
}

export default function DevicesCard() {
  const { can } = useAuth(); const toast = useToast();
  const types = [['bin_sensor', 'bins.manage'], ['gps_tracker', 'vehicles.manage']].filter(([, p]) => can(p)).map(([t]) => t);
  const canManage = (t) => types.includes(t);
  const [key, setKey] = useState(null); const [adding, setAdding] = useState(false); const [open, setOpen] = useState(null);
  const q = useFetch(() => get('/sensors'));
  useSocketEvent('device:online', () => q.reload());
  useSocketEvent('device:offline', () => q.reload());
  const rotate = async (d) => { if (!window.confirm(`Issue a new key for ${d.device_id}? The old key stops working immediately.`)) return; try { setKey(await post(`/sensors/${d.id}/rotate-key`)); } catch (e) { toast.error(e.friendly); } };
  const toggle = async (d) => { try { await put(`/sensors/${d.id}`, { is_active: !d.is_active }); q.reload(); } catch (e) { toast.error(e.friendly); } };
  return (
    <>
      <Card title="IoT devices" action={types.length > 0 && <button className="btn btn-sm" onClick={() => setAdding(true)}>Add device</button>}>
        <Async q={q}>{(rows) => <DataTable pageSize={8} rows={rows} columns={[
          { key: 'device_id', label: 'Device' }, { key: 'device_type', label: 'Type', render: (r) => TYPE[r.device_type] },
          { key: 'bin_code', label: 'Assigned to', render: (r) => r.reg_number || r.bin_code || '—' },
          { key: 'is_simulated', label: 'Source', render: (r) => <SimTag simulated={r.is_simulated} /> },
          { key: 'last_seen_at', label: 'Last seen', render: (r) => ago(r.last_seen_at) },
          { key: 'rssi', label: 'Signal', render: (r) => (r.rssi == null ? '—' : `${r.rssi} dBm`) },
          { key: 'stale', label: 'Link', render: (r) => (!r.is_active ? <Tone tone="neutral">Disabled</Tone> : <Tone tone={r.stale ? 'bad' : 'ok'}>{r.stale ? 'No signal' : 'Online'}</Tone>) },
          { key: 'act', label: '', sortable: false, render: (r) => (<div className="flex gap-1"><button className="btn btn-sm" onClick={() => setOpen(r.id)}>Details</button>
            {canManage(r.device_type) && <><button className="btn btn-sm" onClick={() => rotate(r)}>New key</button><button className="btn btn-sm" onClick={() => toggle(r)}>{r.is_active ? 'Disable' : 'Enable'}</button></>}</div>) },
        ]} />}</Async>
      </Card>
      <KeyBox info={key} onClose={() => setKey(null)} />
      <Modal open={adding} title="Add IoT device" onClose={() => setAdding(false)}>{adding && <AddDevice types={types} onDone={q.reload} onClose={() => setAdding(false)} setKey={setKey} />}</Modal>
      {open && <Details id={open} canManage={canManage} onDone={q.reload} onClose={() => setOpen(null)} />}
    </>
  );
}
