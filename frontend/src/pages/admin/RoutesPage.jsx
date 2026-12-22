import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Route as RouteIcon, Trash2 } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { del, get, post, put } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useSocketEvent } from '../../context/SocketContext';
import MapView from '../../components/MapView';
import { Async, Card, Empty, PageHeader, Tone, useConfirm, StatusBadge } from '../../components/Ui';
import { cap, fmtDateTime } from '../../utils/format';

const TONE = { draft: 'neutral', assigned: 'info', in_progress: 'warn', completed: 'ok', cancelled: 'bad' };

function AssignBox({ route, vehicles, employees, onDone }) {
  const toast = useToast();
  const [vid, setVid] = useState(route.vehicle_id || '');
  const [eid, setEid] = useState(route.employee_id || '');
  const go = async () => { try { await put(`/routes/${route.id}/assign`, { vehicle_id: vid, employee_id: eid }); toast.success('Route assigned. The driver has been notified.'); onDone(); } catch (e) { toast.error(e.friendly); } };
  if (['in_progress', 'completed'].includes(route.status)) return null;
  return (
    <div className="flex flex-wrap gap-2 items-end mt-3">
      <div><label className="label text-xs" htmlFor="assign-vehicle">Vehicle</label><select id="assign-vehicle" className="input" value={vid} onChange={(e) => setVid(e.target.value)}><option value="">Select</option>{vehicles.filter((v) => ['available', 'assigned'].includes(v.status)).map((v) => <option key={v.id} value={v.id}>{v.reg_number} ({v.capacity_liters} L)</option>)}</select></div>
      <div><label className="label text-xs" htmlFor="assign-driver">Driver</label><select id="assign-driver" className="input" value={eid} onChange={(e) => setEid(e.target.value)}><option value="">Select</option>{employees.filter((e) => e.status === 'active').map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></div>
      <button className="btn btn-primary" disabled={!vid || !eid} onClick={go}>{route.status === 'assigned' ? 'Reassign' : 'Assign route'}</button>
    </div>
  );
}

export default function RoutesPage() {
  const { can } = useAuth(); const manage = can('routes.manage');
  const toast = useToast();
  const [confirm, Confirm] = useConfirm();
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [minLevel, setMinLevel] = useState('');
  const [hrs, setHrs] = useState('');
  const q = useFetch(async () => {
    const [routes, vehicles, emps, settings, bins] = await Promise.all([get('/routes'), get('/vehicles').catch(() => []), get('/employees', { size: 100 }).catch(() => ({ items: [] })), get('/settings/public'), get('/bins', { active: true }).catch(() => [])]);
    return { routes, vehicles, employees: emps.items, settings, bins };
  });
  useSocketEvent('collection:update', () => q.reload());

  const generate = async () => {
    setBusy(true);
    try {
      const body = {}; if (minLevel !== '') body.min_level = Number(minLevel); if (hrs !== '') body.include_predicted_hours = Number(hrs);
      const r = await post('/routes/generate', body);
      toast.success(`${r.route_ids.length} draft route(s) created${r.unassigned.length ? `; ${r.unassigned.join(', ')} did not fit any vehicle` : ''}`); q.reload();
    } catch (e) { toast.error(e.friendly); } finally { setBusy(false); }
  };
  const remove = async (r) => { if (await confirm('Delete route?', `${r.name} and its stops will be removed.`, 'Delete')) { try { await del(`/routes/${r.id}`); setSel(null); q.reload(); } catch (e) { toast.error(e.friendly); } } };

  return (
    <>
      <PageHeader title="Collection routes" subtitle="Draft routes are generated from fill levels, predictions and vehicle capacity" />
      <Async q={q}>{(d) => {
        const route = d.routes.find((r) => r.id === sel) || null;
        const depot = { lat: Number(d.settings.depot_lat), lng: Number(d.settings.depot_lng) };
        const shown = route ? [route] : d.routes.filter((r) => ['draft', 'assigned', 'in_progress'].includes(r.status));
        return (
          <div className="grid gap-4 xl:grid-cols-5">
            <div className="xl:col-span-2 space-y-4">
              {manage && <Card title="Generate optimised routes">
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label text-xs" htmlFor="gen-min">Min. fill level (%)</label><input id="gen-min" className="input" type="number" placeholder={d.settings.route_min_level} value={minLevel} onChange={(e) => setMinLevel(e.target.value)} /></div>
                  <div><label className="label text-xs" htmlFor="gen-hrs">…or full within (hours)</label><input id="gen-hrs" className="input" type="number" placeholder={d.settings.route_predict_hours} value={hrs} onChange={(e) => setHrs(e.target.value)} /></div>
                </div>
                <button className="btn btn-primary w-full mt-3" onClick={generate} disabled={busy}><RouteIcon size={15} />{busy ? 'Calculating…' : 'Generate / recalculate'}</button>
                <p className="text-xs text-muted mt-2">Recalculating replaces unassigned drafts. Distances and times are estimates (straight-line × road factor), not live traffic.</p>
              </Card>}
              <Card title={`Routes (${d.routes.length})`}>
                {d.routes.length === 0 ? <Empty title="No routes yet" hint="Generate routes when bins reach the pickup level." /> : d.routes.map((r) => {
                  const done = r.stops.filter((s) => s.status !== 'pending').length;
                  return (
                    <button key={r.id} onClick={() => setSel(r.id === sel ? null : r.id)} className={`w-full text-left p-3 rounded-md border mb-2 ${r.id === sel ? 'border-emerald bg-tint' : 'border-line hover:bg-tint'}`}>
                      <div className="flex justify-between gap-2"><span className="font-medium text-sm">{r.reg_number || 'No vehicle'} · {r.stops.length} stops</span><Tone tone={TONE[r.status]}>{cap(r.status)}</Tone></div>
                      <div className="text-xs text-muted mt-1">{r.driver_name || 'No driver'} · ≈{r.total_distance_km} km · ≈{r.est_duration_min} min · {fmtDateTime(r.created_at)}</div>
                      {r.status !== 'draft' && <div className="h-1.5 rounded bg-line mt-2"><div className="h-1.5 rounded bg-emerald" style={{ width: `${(done / Math.max(1, r.stops.length)) * 100}%` }} /></div>}
                    </button>); })}
              </Card>
            </div>
            <div className="xl:col-span-3 space-y-4">
              <Card><MapView bins={d.bins} routes={shown} depot={depot} height={380} /></Card>
              {route && (
                <Card title={route.name} action={manage && ['draft', 'assigned', 'cancelled'].includes(route.status) && <button className="btn btn-sm" onClick={() => remove(route)}><Trash2 size={13} />Delete</button>}>
                  <div className="text-sm text-muted mb-3">Vehicle {route.reg_number || '—'} · Driver {route.driver_name || '—'} · ≈{route.total_distance_km} km (est.) · ≈{route.est_duration_min} min (est.) · load ≈{route.est_load_liters} L · engine: {route.algorithm}</div>
                  <ol className="divide-y divide-line/60">{route.stops.map((s) => (
                    <li key={s.id} className="py-2 flex items-center gap-3 text-sm"><span className="w-6 h-6 rounded-full bg-tint grid place-items-center text-xs font-medium">{s.order}</span>
                      <Link className="flex-1 hover:underline" to={`/admin/bins/${s.bin_id}`}>{s.name} <span className="text-muted">({s.bin_code})</span></Link>
                      <StatusBadge status={s.bin_status} /><span className="w-10 text-right">{Number(s.waste_level).toFixed(0)}%</span>
                      <Tone tone={s.status === 'collected' ? 'ok' : s.status === 'failed' ? 'bad' : 'neutral'}>{cap(s.status)}</Tone></li>))}</ol>
                  {manage && <AssignBox route={route} vehicles={d.vehicles} employees={d.employees} onDone={q.reload} />}
                </Card>)}
            </div>
          </div>);
      }}</Async>
      {Confirm}
    </>
  );
}
