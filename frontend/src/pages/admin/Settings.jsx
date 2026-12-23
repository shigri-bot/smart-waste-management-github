import useFetch from '../../hooks/useFetch';
import { get, put } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import DevicesCard from '../../components/DevicesCard';
import { Async, Card, FormError, Input, PageHeader, Select, useForm } from '../../components/Ui';

const FIELDS = [
  ['Alerts', [['alert_cooldown_minutes', 'Alert cooldown (minutes)', 'Minimum time between repeat notifications for the same open alert'], ['offline_minutes', 'Mark sensor offline after (minutes)'], ['overdue_hours', 'Collection overdue after (hours)']]],
  ['Routing', [['depot_name', 'Depot name'], ['depot_lat', 'Depot latitude'], ['depot_lng', 'Depot longitude'], ['route_min_level', 'Pickup level (%)', 'Bins at or above this level get a route stop'],
    ['route_predict_hours', 'Also include bins predicted full within (hours)'], ['avg_speed_kmh', 'Average speed (km/h)', 'Used only for duration estimates'], ['minutes_per_stop', 'Minutes per stop'], ['road_factor', 'Road factor', 'Multiplies straight-line distance to estimate road distance']]],
  ['Vehicle tracking', [['gps_offline_seconds', 'Tracker offline after (seconds)'], ['moving_speed_kmh', 'Moving above (km/h)'], ['idle_alert_minutes', 'Alert when stationary on a route (minutes)'],
    ['gps_retention_days', 'Keep GPS history (days)'], ['telemetry_retention_days', 'Keep device telemetry (days)']]],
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
export default function Settings() {
  const s = useFetch(() => get('/settings'));
  return (
    <>
      <PageHeader title="System settings" />
      <div className="space-y-4">
        <div className="min-w-0"><DevicesCard /></div>
        <div className="max-w-3xl"><Async q={s}>{(d) => <SettingsForm initial={d} onSaved={(r) => s.setData(r)} />}</Async></div>
      </div>
    </>
  );
}
