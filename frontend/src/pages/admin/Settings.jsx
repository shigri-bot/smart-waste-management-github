import useFetch from '../../hooks/useFetch';
import { get, post, put } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useState } from 'react';
import { Modal } from '../../components/Ui';
import { useToast } from '../../context/ToastContext';
import DataTable from '../../components/DataTable';
import { Async, Card, FormError, Input, PageHeader, Select, SimTag, Tone, useForm } from '../../components/Ui';
import { ago } from '../../utils/format';

const FIELDS = [
  ['Alerts', [['alert_cooldown_minutes', 'Alert cooldown (minutes)', 'Minimum time between repeat notifications for the same open alert'], ['offline_minutes', 'Mark sensor offline after (minutes)'], ['overdue_hours', 'Collection overdue after (hours)']]],
  ['Routing', [['depot_name', 'Depot name'], ['depot_lat', 'Depot latitude'], ['depot_lng', 'Depot longitude'], ['route_min_level', 'Pickup level (%)', 'Bins at or above this level get a route stop'],
    ['route_predict_hours', 'Also include bins predicted full within (hours)'], ['avg_speed_kmh', 'Average speed (km/h)', 'Used only for duration estimates'], ['minutes_per_stop', 'Minutes per stop'], ['road_factor', 'Road factor', 'Multiplies straight-line distance to estimate road distance']]],
  ['AI', [['train_min_samples', 'Minimum examples before training'], ['retrain_every_hours', 'Auto-retrain: at most every (hours)'], ['retrain_min_new_readings', 'Auto-retrain: needs this many new hardware readings']]],
];
function SettingsForm({ initial, onSaved }) {
  const toast = useToast();
  const f = useForm(initial);
  const save = f.submit(async (v) => { const r = await put('/settings', v); onSaved(r); toast.success('Settings saved'); });
  return (
    <form onSubmit={save} className="space-y-4">
      {FIELDS.map(([title, fields]) => (
        <Card key={title} title={title}><div className="grid sm:grid-cols-2 gap-x-4">{fields.map(([k, label, hint]) => <Input key={k} label={label} hint={hint} required {...f.bind(k)} />)}</div></Card>))}
      <Card title="Automatic retraining"><Select label="Retrain the model automatically" {...f.bind('auto_retrain')}><option value="true">Enabled</option><option value="false">Disabled</option></Select>
        <p className="text-xs text-muted">Uses real (non-simulated) readings only. Checked hourly; the AI service still refuses to train on too little data.</p></Card>
      <Card title="Route engine"><Select label="Route optimiser" {...f.bind('route_engine')}><option value="heuristic">Built-in heuristic (always available)</option><option value="ortools">OR-Tools (needs it installed on the AI service)</option></Select>
        <p className="text-xs text-muted">If OR-Tools is selected but not installed, routes are still generated with the built-in planner and labelled as a fallback.</p></Card>
      <Card title="Notification channels"><div className="grid sm:grid-cols-2 gap-x-4">
        <Select label="SMS (Twilio)" {...f.bind('notify_sms')}><option value="true">Enabled</option><option value="false">Disabled</option></Select>
        <Select label="Email (SMTP)" {...f.bind('notify_email')}><option value="true">Enabled</option><option value="false">Disabled</option></Select></div>
        <p className="text-xs text-muted">Credentials live in backend/.env. Channels without credentials are recorded as “skipped” in the alert log, never as sent.</p></Card>
      <FormError error={f.err} /><button className="btn btn-primary" disabled={f.busy}>Save settings</button>
    </form>
  );
}
function KeyBox({ info, onClose }) {
  return (
    <Modal open={!!info} title="Device key" onClose={onClose}>
      <p className="text-sm mb-2">Copy this key into the ESP32 <code>config.h</code> (or MQTT payload) for <strong>{info?.device_id}</strong>. It is shown only once.</p>
      <code className="block p-3 rounded bg-tint break-all text-sm select-all">{info?.device_api_key}</code>
      <div className="flex justify-end mt-4"><button className="btn btn-primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}
function AddDevice({ onDone, onClose, setKey }) {
  const f = useForm({ device_id: '', is_simulated: false });
  const save = f.submit(async (v) => { const r = await post('/sensors', { device_id: v.device_id, is_simulated: v.is_simulated }); setKey(r); onDone(); onClose(); });
  return (<form onSubmit={save}><Input label="Device ID" required minLength={3} hint="Printed in the firmware, e.g. BIN-013. Link it to a bin from Bin management." {...f.bind('device_id')} />
    <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={f.v.is_simulated} onChange={(e) => f.setV((v) => ({ ...v, is_simulated: e.target.checked }))} />Simulated device (demo only)</label><FormError error={f.err} />
    <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Create device</button></div></form>);
}

export default function Settings() {
  const { can } = useAuth(); const manage = can('bins.manage');
  const toast = useToast();
  const [key, setKey] = useState(null); const [adding, setAdding] = useState(false);
  const s = useFetch(() => get('/settings'));
  const sensors = useFetch(() => get('/sensors').catch(() => []));
  const rotate = async (d) => { if (!window.confirm(`Issue a new key for ${d.device_id}? The old key stops working immediately.`)) return; try { setKey(await post(`/sensors/${d.id}/rotate-key`)); } catch (e) { toast.error(e.friendly); } };
  const toggle = async (d) => { try { await put(`/sensors/${d.id}`, { is_active: !d.is_active }); sensors.reload(); } catch (e) { toast.error(e.friendly); } };
  return (
    <>
      <PageHeader title="System settings" />
      <div className="grid gap-4 xl:grid-cols-2">
        <Async q={s}>{(d) => <SettingsForm initial={d} onSaved={(r) => s.setData(r)} />}</Async>
        <Card title="IoT devices" action={manage && <button className="btn btn-sm" onClick={() => setAdding(true)}>Add device</button>}><Async q={sensors}>{(rows) => <DataTable pageSize={8} rows={rows} columns={[
          { key: 'device_id', label: 'Device' }, { key: 'bin_code', label: 'Bin' }, { key: 'is_simulated', label: 'Source', render: (r) => <SimTag simulated={r.is_simulated} /> },
          { key: 'last_seen_at', label: 'Last seen', render: (r) => ago(r.last_seen_at) },
          { key: 'rssi', label: 'Signal', render: (r) => (r.rssi == null ? '—' : `${r.rssi} dBm`) }, { key: 'firmware', label: 'Firmware', render: (r) => r.firmware || '—' }, { key: 'stale', label: 'Link', render: (r) => !r.is_active ? <Tone tone="neutral">Disabled</Tone> : <Tone tone={r.stale ? 'bad' : 'ok'}>{r.stale ? 'No signal' : 'Online'}</Tone> },
          { key: 'act', label: '', sortable: false, render: (r) => !manage ? null : <div className="flex gap-1"><button className="btn btn-sm" onClick={() => rotate(r)}>New key</button><button className="btn btn-sm" onClick={() => toggle(r)}>{r.is_active ? 'Disable' : 'Enable'}</button></div> }]} />}</Async></Card>
      </div>
      <KeyBox info={key} onClose={() => setKey(null)} />
      <Modal open={adding} title="Add IoT device" onClose={() => setAdding(false)}><AddDevice onDone={sensors.reload} onClose={() => setAdding(false)} setKey={setKey} /></Modal>
    </>
  );
}
