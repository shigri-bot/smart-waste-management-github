import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import useFetch from '../../hooks/useFetch';
import { get, post } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useSocketEvent } from '../../context/SocketContext';
import { Async, Card, Empty, FormError, Modal, PageHeader, SimTag, StatusBadge, Tone, useForm } from '../../components/Ui';
import { Gauge } from '../../components/BinGauge';
import MapView from '../../components/MapView';
import { ago, fmtDateTime, hoursLabel } from '../../utils/format';

const Row = ({ k, v }) => <div className="flex justify-between gap-4 py-1.5 border-b border-line/60 text-sm"><span className="text-muted">{k}</span><span className="text-right">{v}</span></div>;

function IssueModal({ bin, open, onClose }) {
  const toast = useToast();
  const f = useForm({ issue: 'inaccessible', notes: '' });
  const send = f.submit(async (v) => { await post('/collections/report-issue', { bin_id: bin.id, ...v }); toast.success('Issue reported to the administrator'); onClose(); });
  return (
    <Modal open={open} title="Report a problem with this bin" onClose={onClose}>
      <form onSubmit={send}>
        <label className="label" htmlFor="issue-kind">What is wrong?</label>
        <select id="issue-kind" className="input mb-3" {...f.bind('issue')}><option value="inaccessible">Inaccessible</option><option value="damaged">Damaged</option><option value="blocked">Blocked</option><option value="other">Other</option></select>
        <label className="label" htmlFor="issue-notes">Notes</label><textarea id="issue-notes" className="input mb-3" rows={3} {...f.bind('notes')} /><FormError error={f.err} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={f.busy}>Send report</button></div>
      </form>
    </Modal>
  );
}

export default function BinDetails({ base }) {
  const { id } = useParams();
  const { user, can } = useAuth();
  const [hours, setHours] = useState(24);
  const [issue, setIssue] = useState(false);
  const q = useFetch(() => get(`/bins/${id}`), [id]);
  const r = useFetch(() => get(`/bins/${id}/readings`, { hours }), [id, hours]);
  useSocketEvent('bin:update', (p) => { if (String(p.id) === String(id)) { q.reload(); r.reload(); } });

  return (
    <Async q={q}>{(b) => {
      const p = b.latest_prediction;
      const data = (r.data || []).map((x) => ({ t: new Date(x.recorded_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }), level: Number(x.waste_level) }));
      return (
        <>
          <PageHeader title={b.name} subtitle={`${b.bin_code} · ${b.location_text || 'No address'}`}
            actions={<>
              <Link className="btn" to={`${base}/${user.role !== 'employee' ? 'bins' : 'tasks'}`}>Back</Link>
              {user.role === 'employee' && <button className="btn btn-primary" onClick={() => setIssue(true)}>Report a problem</button>}
            </>} />
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Current level">
              <div className="flex items-center gap-5"><Gauge level={Number(b.waste_level)} status={b.status} />
                <div><div className="font-display text-4xl font-bold">{b.waste_level == null ? '—' : `${Number(b.waste_level).toFixed(1)}%`}</div><StatusBadge status={b.status} /></div></div>
              <div className="mt-4">
                <Row k="Last communication" v={`${ago(b.last_reading_at)}${b.last_reading_at ? ` (${fmtDateTime(b.last_reading_at)})` : ''}`} />
                <Row k="Last collected" v={b.last_collected_at ? fmtDateTime(b.last_collected_at) : 'No record'} />
                <Row k="Capacity" v={`${b.capacity_liters} L`} />
                <Row k="Calibration" v={`empty ${b.empty_distance_cm} cm · full ${b.full_distance_cm} cm`} />
                <Row k="Thresholds" v={`warn ${b.warning_threshold}% · full ${b.full_threshold}% · critical ${b.critical_threshold}%`} />
                <Row k="Device" v={b.device_id ? <span className="inline-flex gap-2 items-center">{b.device_id}<SimTag simulated={b.sensor_simulated} /></span> : 'None linked'} />
                <Row k="Record" v={<Tone tone={b.is_active ? 'ok' : 'neutral'}>{b.is_active ? 'Active' : 'Inactive'}</Tone>} />
              </div>
            </Card>
            <Card title="Location" className="lg:col-span-2"><MapView bins={[b]} height={300} base={base} /></Card>
            <Card title="Sensor history" className="lg:col-span-2" action={
              <select className="input w-auto py-1" value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label="History range">
                <option value={6}>6 hours</option><option value={24}>24 hours</option><option value={72}>3 days</option><option value={168}>7 days</option></select>}>
              {data.length === 0 ? <Empty title="No readings in this range" /> : (
                <div style={{ height: 260 }}><ResponsiveContainer><LineChart data={data}><CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
                  <XAxis dataKey="t" stroke="rgb(var(--muted))" fontSize={11} minTickGap={50} /><YAxis domain={[0, 100]} unit="%" stroke="rgb(var(--muted))" fontSize={11} />
                  <Tooltip contentStyle={{ background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', fontSize: 12 }} />
                  <ReferenceLine y={b.full_threshold} stroke="rgb(var(--st-full))" strokeDasharray="4 4" /><Line dataKey="level" name="Level %" stroke="rgb(var(--emerald))" dot={false} strokeWidth={2} /></LineChart></ResponsiveContainer></div>)}
              <p className="text-xs text-muted mt-2">Measured by the bin’s sensor. Dashed line = full threshold.</p>
            </Card>
            {can('predictions.view') && (
              <Card title="AI prediction">
                {!p ? <Empty title="No prediction yet" hint="Run predictions from the AI Predictions page." /> : (
                  <div className="text-sm">
                    <div className="flex gap-2 mb-3"><Tone tone={p.method === 'ml_model' ? 'ok' : 'warn'}>{p.method === 'ml_model' ? 'Trained model' : 'Baseline estimate'}</Tone><Tone tone="neutral">{p.confidence} confidence</Tone></div>
                    <Row k="Time until full" v={hoursLabel(p.hours_until_full)} />
                    {p.horizons.slice(0, 3).map((h) => <Row key={h.hours} k={`In ${h.hours} h`} v={`${Number(h.level).toFixed(0)}%`} />)}
                    {p.error_margin != null && <Row k="Typical error" v={`±${p.error_margin} points`} />}
                    <p className="text-xs text-muted mt-3">{p.note}</p><p className="text-xs text-muted">Estimated {ago(p.created_at)}. Estimates are not measurements.</p>
                  </div>)}
              </Card>)}
          </div>
          <IssueModal bin={b} open={issue} onClose={() => setIssue(false)} />
        </>);
    }}</Async>
  );
}
