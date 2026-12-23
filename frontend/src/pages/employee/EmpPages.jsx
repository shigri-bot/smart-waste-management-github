import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Crosshair } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { get, post, put } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useSocketEvent } from '../../context/SocketContext';
import { useToast } from '../../context/ToastContext';
import MapView from '../../components/MapView';
import DataTable from '../../components/DataTable';
import { Async, Card, Empty, FormError, Modal, PageHeader, StatusBadge, Tone, useForm } from '../../components/Ui';
import { cap, fmtDate, fmtDateTime } from '../../utils/format';
import { COLL_TONE } from '../admin/Collections';

const RTONE = { assigned: 'info', in_progress: 'warn', completed: 'ok', cancelled: 'bad' };

export function MyRoutes() {
  const q = useFetch(() => get('/routes'));
  return (
    <>
      <PageHeader title="My routes" />
      <Async q={q}>{(rows) => rows.length === 0 ? <Card><Empty title="No routes assigned yet" /></Card> : (
        <div className="space-y-3">{rows.map((r) => (
          <Link key={r.id} to={`/employee/routes/${r.id}`} className="card p-4 block hover:bg-tint">
            <div className="flex justify-between gap-2"><span className="font-medium">{r.name}</span><Tone tone={RTONE[r.status]}>{cap(r.status)}</Tone></div>
            <div className="text-sm text-muted mt-1">{r.stops.length} stops · ≈{r.total_distance_km} km · ≈{r.est_duration_min} min (estimates) · {r.reg_number}</div>
          </Link>))}</div>)}</Async>
    </>
  );
}

function StopModal({ stop, status, routeId, onClose, onDone }) {
  const toast = useToast();
  const f = useForm({ notes: '' });
  const go = f.submit(async (v) => { await put(`/routes/${routeId}/stops/${stop.id}`, { status, notes: v.notes || null }); toast.success(status === 'collected' ? 'Marked as collected' : 'Marked as failed'); onDone(); onClose(); });
  return (
    <Modal open={!!stop} title={`${status === 'collected' ? 'Mark collected' : 'Mark failed'}: ${stop?.name}`} onClose={onClose}>
      <form onSubmit={go}><label className="label" htmlFor="task-notes">Notes {status === 'failed' ? '(what stopped you?)' : '(optional)'}</label>
        <textarea id="task-notes" className="input mb-3" rows={3} required={status === 'failed'} {...f.bind('notes')} /><FormError error={f.err} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className={`btn ${status === 'collected' ? 'btn-primary' : 'btn-danger'}`} disabled={f.busy}>Confirm</button></div></form>
    </Modal>
  );
}

export function RouteDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [modal, setModal] = useState(null);
  const [gps, setGps] = useState(false);
  const watch = useRef(null); const lastSent = useRef(0);
  const q = useFetch(() => get(`/routes/${id}`), [id]);
  const veh = useFetch(() => get('/vehicles'));
  const track = useFetch(() => get(`/tracking/routes/${id}`), [id]);
  useSocketEvent('route:updated', (p) => { if (p.id === id) { q.reload(); track.reload(); } });

  // Real device GPS (browser geolocation), sent at most every 20 s while the toggle is on.
  useEffect(() => {
    const route = q.data;
    if (!gps || !route?.vehicle_id) return undefined;
    if (!navigator.geolocation) { toast.error('This device does not support location.'); setGps(false); return undefined; }
    watch.current = navigator.geolocation.watchPosition((pos) => {
      if (Date.now() - lastSent.current < 20000) return; lastSent.current = Date.now();
      post(`/vehicles/${route.vehicle_id}/location`, { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }).catch(() => {});
    }, () => { toast.error('Location permission denied.'); setGps(false); }, { enableHighAccuracy: true });
    return () => navigator.geolocation.clearWatch(watch.current);
  }, [gps, q.data?.vehicle_id]); // eslint-disable-line

  const start = async () => { try { await post(`/routes/${id}/start`); toast.success('Route started'); q.reload(); } catch (e) { toast.error(e.friendly); } };
  return (
    <Async q={q}>{(r) => {
      const next = r.stops.find((s) => s.status === 'pending');
      const bins = r.stops.map((s) => ({ id: s.bin_id, name: s.name, bin_code: s.bin_code, latitude: s.lat, longitude: s.lng, status: s.bin_status, waste_level: s.waste_level }));
      const myVeh = (veh.data || []).filter((v) => v.id === r.vehicle_id);
      return (<>
        <PageHeader title={r.name} subtitle={`${r.reg_number || ''} · ≈${r.total_distance_km} km · ≈${r.est_duration_min} min (estimates)`} actions={<Link className="btn" to="/employee/routes">Back</Link>} />
        <div className="space-y-4">
          {r.status === 'assigned' && <button className="btn btn-primary w-full py-3" onClick={start}>Start route</button>}
          {r.status === 'in_progress' && <label className="card p-3 flex items-center gap-3 text-sm"><input type="checkbox" checked={gps} onChange={(e) => setGps(e.target.checked)} /><Crosshair size={16} />Share my live location with the control room (uses this device’s GPS)</label>}
          {r.status === 'completed' && <Card><p className="text-sm">Route completed {fmtDateTime(r.completed_at)}. Thank you.</p></Card>}
          {track.data && (
            <Card><p className="text-sm">{track.data.progress.percent}% done · GPS-measured {track.data.actual_distance_km} km{track.data.sources.includes('simulated') ? ' (SIMULATED)' : ''}
              {track.data.remaining ? ` · ≈${track.data.remaining.km} km remaining (estimate)` : ''}</p></Card>)}
          <Card><MapView bins={bins} routes={[r]} vehicles={myVeh} base="/employee" height={300} /></Card>
          <Card title={`Stops (${r.stops.filter((s) => s.status !== 'pending').length}/${r.stops.length} done)`}>
            <ol className="divide-y divide-line/60">{r.stops.map((s) => (
              <li key={s.id} className={`py-3 ${s === next && r.status === 'in_progress' ? 'bg-tint -mx-4 px-4' : ''}`}>
                <div className="flex items-start gap-3"><span className="w-7 h-7 shrink-0 rounded-full bg-tint grid place-items-center text-sm font-medium">{s.order}</span>
                  <div className="flex-1 min-w-0"><Link to={`/employee/bins/${s.bin_id}`} className="font-medium hover:underline">{s.name}</Link>
                    <div className="text-xs text-muted">{s.location_text} · {s.leg_km} km from previous (est.)</div>
                    <div className="flex gap-2 mt-1 items-center"><StatusBadge status={s.bin_status} /><span className="text-sm">{Number(s.waste_level).toFixed(0)}%</span><Tone tone={s.status === 'collected' ? 'ok' : s.status === 'failed' ? 'bad' : 'neutral'}>{cap(s.status)}</Tone></div></div>
                </div>
                {r.status === 'in_progress' && s.status === 'pending' && (
                  <div className="flex gap-2 mt-3 ml-10"><button className="btn btn-primary flex-1" onClick={() => setModal({ stop: s, status: 'collected' })}>Collected</button><button className="btn flex-1" onClick={() => setModal({ stop: s, status: 'failed' })}>Couldn’t collect</button></div>)}
              </li>))}</ol>
          </Card>
        </div>
        {modal && <StopModal {...modal} routeId={id} onClose={() => setModal(null)} onDone={() => { q.reload(); track.reload(); }} />}
      </>);
    }}</Async>
  );
}

function TaskModal({ task, status, onClose, onDone }) {
  const toast = useToast();
  const f = useForm({ notes: '' });
  const go = f.submit(async (v) => { await put(`/collections/${task.id}/complete`, { status, notes: v.notes || null }); toast.success(status === 'collected' ? 'Marked as collected' : 'Marked as failed'); onDone(); onClose(); });
  return (
    <Modal open title={`${status === 'collected' ? 'Mark collected' : 'Mark failed'}: ${task.bin_name}`} onClose={onClose}>
      <form onSubmit={go}><label className="label" htmlFor="task-notes">Notes {status === 'failed' ? '(what stopped you?)' : '(optional)'}</label>
        <textarea id="task-notes" className="input mb-3" rows={3} required={status === 'failed'} {...f.bind('notes')} /><FormError error={f.err} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className={`btn ${status === 'collected' ? 'btn-primary' : 'btn-danger'}`} disabled={f.busy}>Confirm</button></div></form>
    </Modal>
  );
}

export function Tasks() {
  const [modal, setModal] = useState(null);
  const q = useFetch(() => get('/collections'));
  return (
    <>
      <PageHeader title="Collection tasks" subtitle="Bins you still need to empty" />
      <Async q={q}>{(rows) => {
        const open = rows.filter((r) => ['assigned', 'in_progress'].includes(r.status));
        return open.length === 0 ? <Card><Empty title="No open tasks" hint="New tasks appear when a route is assigned to you." /></Card> : (
          <div className="space-y-3">{open.map((t) => (
            <div key={t.id} className="card p-4">
              <Link to={t.route_id ? `/employee/routes/${t.route_id}` : `/employee/bins/${t.bin_id}`} className="flex justify-between items-center hover:underline">
                <div><div className="font-medium">{t.bin_name}</div><div className="text-xs text-muted">{t.bin_code} · {t.location_text}{t.scheduled_for ? ` · planned ${t.scheduled_for}` : ''}</div>{t.notes && <div className="text-xs mt-1">{t.notes}</div>}</div>
                <div className="text-right"><Tone tone={COLL_TONE[t.status]}>{cap(t.status)}</Tone><div className="text-xs text-muted mt-1">{t.level_before != null ? `${Number(t.level_before).toFixed(0)}% when assigned` : ''}</div></div></Link>
              {!t.route_id && <div className="flex gap-2 mt-3"><button className="btn btn-primary flex-1" onClick={() => setModal({ task: t, status: 'collected' })}>Collected</button><button className="btn flex-1" onClick={() => setModal({ task: t, status: 'failed' })}>Couldn’t collect</button></div>}
            </div>))}</div>);
      }}</Async>
      {modal && <TaskModal {...modal} onClose={() => setModal(null)} onDone={q.reload} />}
    </>
  );
}

export function History() {
  const q = useFetch(() => get('/collections'));
  return (
    <>
      <PageHeader title="My collection history" />
      <Card><Async q={q}>{(rows) => <DataTable pageSize={10} rows={rows.filter((r) => ['collected', 'failed'].includes(r.status))} empty={<Empty title="No completed collections yet" />} columns={[
        { key: 'bin_name', label: 'Bin', render: (r) => `${r.bin_name} (${r.bin_code})` }, { key: 'status', label: 'Result', render: (r) => <Tone tone={COLL_TONE[r.status]}>{cap(r.status)}</Tone> },
        { key: 'collected_at', label: 'When', render: (r) => fmtDateTime(r.collected_at) }, { key: 'notes', label: 'Notes' }]} />}</Async></Card>
    </>
  );
}

export function MySchedule() {
  const q = useFetch(() => get('/schedules'));
  return (
    <>
      <PageHeader title="My schedule" />
      <Async q={q}>{(rows) => rows.length === 0 ? <Card><Empty title="Nothing scheduled" /></Card> : (
        <div className="space-y-3">{rows.map((s) => (
          <div key={s.id} className="card p-4"><div className="font-medium">{fmtDate(s.collection_date)}{s.slot_label && ` · ${s.slot_label} (${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)})`}</div>
            <div className="text-sm text-muted">{s.reg_number || 'No vehicle'}{s.route_name && ` · ${s.route_name}`}</div>{s.notes && <div className="text-sm mt-1">{s.notes}</div>}</div>))}</div>)}</Async>
    </>
  );
}
