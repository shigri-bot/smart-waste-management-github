import { useCallback, useEffect, useRef, useState } from 'react';
import useFetch from '../../hooks/useFetch';
import { get } from '../../services/api';
import { useSocket, useSocketEvent } from '../../context/SocketContext';
import TrackingMap from '../../components/TrackingMap';
import { TruckCard, LivePanel, RouteHistory } from '../../components/MapPanels';
import { Async, Card, Empty, PageHeader, Tone } from '../../components/Ui';
import { cap, fmtDateTime } from '../../utils/format';
import { VEH_STATUS, FIX_LABEL, sourceOf, filterFleet, mergeVehicle, lastUpdate } from '../../utils/tracking';

const Row = ({ k, v }) => <div className="flex justify-between gap-3 py-1 border-b border-line/60 text-sm"><span className="text-muted">{k}</span><span className="text-right">{v}</span></div>;

function Weather() {
  const q = useFetch(() => get('/weather'));
  const w = q.data;
  if (!w?.available) return null;
  return (
    <Card title="Weather at depot">
      <div className="text-sm">{w.temperature_c}°C now · {w.days.map((d) => `${d.date.slice(5)}: ${d.max_c}°C, rain ${d.rain_chance}%`).join(' · ')}</div>
      {w.advice.map((a) => <div key={a} className="text-sm mt-1">{a}</div>)}
      <div className="text-xs text-muted mt-1"><a className="underline" href="https://open-meteo.com/">{w.attribution}</a></div>
    </Card>
  );
}

function History({ vehicleId, onTrail }) {
  const [hours, setHours] = useState('');
  const [info, setInfo] = useState('');
  useEffect(() => { setHours(''); setInfo(''); onTrail([]); }, [vehicleId, onTrail]);
  const load = async (h) => {
    setHours(h); setInfo('');
    if (!h) return onTrail([]);
    try {
      const r = await get(`/vehicles/${vehicleId}/positions`, { hours: h, size: 1000 });
      onTrail([...r.items].reverse());
      const sim = r.items.some((p) => p.source === 'simulated');
      return setInfo(`${r.total} fixes${r.total > r.items.length ? ` (newest ${r.items.length} shown)` : ''}${sim ? ' · includes SIMULATED data' : ''}`);
    } catch (e) { return setInfo(e.friendly); }
  };
  return (
    <div className="mt-3">
      <label className="label text-xs" htmlFor="hist">Location history</label>
      <select id="hist" className="input" value={hours} onChange={(e) => load(e.target.value)}>
        <option value="">Hidden</option><option value="1">Last hour</option><option value="8">Last 8 hours</option><option value="24">Last 24 hours</option><option value="168">Last 7 days</option>
      </select>
      {info && <p className="text-xs text-muted mt-1">{info}</p>}
    </div>
  );
}

function RouteCard({ t }) {
  const p = t.progress;
  return (
    <Card title={`Route: ${t.name}`} action={<Tone tone={t.status === 'in_progress' ? 'warn' : t.status === 'completed' ? 'ok' : 'info'}>{cap(t.status)}</Tone>}>
      <div className="h-2 rounded bg-line" role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100}><div className="h-2 rounded bg-emerald" style={{ width: `${p.percent}%` }} /></div>
      <div className="grid sm:grid-cols-2 gap-x-6 mt-2">
        <Row k="Progress" v={`${p.percent}%`} /><Row k="Stops done / pending" v={`${p.completed + p.failed} / ${p.pending}${p.failed ? ` (${p.failed} failed)` : ''}`} />
        <Row k="Travelled (measured by GPS)" v={t.gps_points ? `${t.actual_distance_km} km${t.sources.includes('simulated') ? ' · SIMULATED' : ''}` : 'no GPS data yet'} />
        <Row k="Planned (estimate)" v={t.planned_distance_km == null ? '—' : `≈${t.planned_distance_km} km`} />
        <Row k="Remaining (estimate)" v={t.remaining ? `≈${t.remaining.km} km${t.remaining.duration_min != null ? `, ≈${t.remaining.duration_min} min` : ''}` : '—'} />
        <Row k="Estimate method" v={!t.remaining ? '—' : t.remaining.method === 'osrm-road-estimate' ? 'Road distance (OSRM, no traffic)' : 'Straight line × road factor'} />
        <Row k="Started" v={fmtDateTime(t.started_at)} />
      </div>
      {t.planned && (
        <table className="table w-full mt-3 text-sm">
          <thead><tr><th className="text-left">From</th><th className="text-left">To</th><th className="text-right">Distance</th></tr></thead>
          <tbody>{t.planned.legs.map((l, i) => <tr key={i}><td>{l.from}</td><td>{l.to}</td><td className="text-right">≈{l.km} km</td></tr>)}</tbody>
        </table>)}
      <ol className="mt-3 text-sm">{t.stops.map((s) => <li key={s.id} className="flex justify-between py-1 border-b border-line/60"><span>{s.order}. {s.name}</span><Tone tone={s.status === 'collected' ? 'ok' : s.status === 'failed' ? 'bad' : 'neutral'}>{cap(s.status)}</Tone></li>)}</ol>
    </Card>
  );
}

export default function Tracking() {
  const { connected } = useSocket();
  const [live, setLive] = useState(true);
  const [sel, setSel] = useState(null);
  const [filters, setFilters] = useState({ q: '', driver: '', status: '' });
  const [tracking, setTracking] = useState(null);
  const [trail, setTrail] = useState([]);
  const [today, setToday] = useState(null);
  const q = useFetch(async () => { const [fleet, settings] = await Promise.all([get('/tracking/vehicles'), get('/settings/public')]); return { fleet, settings }; });
  const selected = q.data?.fleet.find((v) => v.id === sel) || null;
  const routeId = selected?.route?.id || null;
  const wanted = useRef(routeId); wanted.current = routeId;

  const loadRoute = useCallback(() => {
    if (!routeId) return setTracking(null);
    return get(`/tracking/routes/${routeId}`).then((t) => { if (wanted.current === routeId) setTracking(t); }).catch(() => setTracking(null));
  }, [routeId]);
  useEffect(() => { setTracking(null); loadRoute(); }, [loadRoute]);

  const picked = useRef(false);
  const wantedVehicle = useRef(sel); wantedVehicle.current = sel;
  // Open on the vehicle that is out working, so the map is filled in without a click.
  useEffect(() => {
    if (picked.current || !q.data?.fleet.length) return;
    picked.current = true;
    const f = q.data.fleet;
    setSel((f.find((v) => v.route?.status === 'in_progress') || f.find((v) => v.lat != null) || f[0]).id);
  }, [q.data]);
  const loadToday = useCallback(() => {
    if (!sel) return setToday(null);
    return get(`/vehicles/${sel}/today`).then((t) => { if (wantedVehicle.current === sel) setToday(t); }).catch(() => setToday(null));
  }, [sel]);
  useEffect(() => { setToday(null); loadToday(); }, [loadToday]);

  // Sockets push positions; the timer only refreshes what ages by itself (offline status, distances).
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(() => { q.reload(); loadRoute(); loadToday(); }, 30000);
    return () => clearInterval(t);
  }, [live, loadRoute, loadToday]); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (p) => {
    if (!live) return;
    q.setData((d) => d && { ...d, fleet: mergeVehicle(d.fleet, p) });
    if (p.id === sel && p.lat != null) setTrail((t) => (t.length ? [...t, { lat: p.lat, lng: p.lng }] : t));
  };
  useSocketEvent('vehicle:update', apply);
  useSocketEvent('vehicle:status', apply);
  useSocketEvent('route:updated', () => { if (live) { q.reload(); loadRoute(); } });
  const toggle = (on) => { setLive(on); if (on) { q.reload(); loadRoute(); loadToday(); } };
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <PageHeader title="Vehicle tracking" subtitle="Live positions from GPS trackers and driver phones"
        actions={<>
          <Tone tone={connected && live ? 'ok' : 'neutral'}>{!live ? 'Paused' : connected ? 'Live' : 'Reconnecting'}</Tone>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={live} onChange={(e) => toggle(e.target.checked)} />Live tracking</label>
        </>} />
      <Async q={q}>{({ fleet, settings }) => {
        const shown = filterFleet(fleet, filters);
        const drivers = [...new Set(fleet.map((v) => v.driver_name).filter(Boolean))].sort();
        const depot = [Number(settings.depot_lat), Number(settings.depot_lng)];
        return (
          <div className="space-y-4">
            <Card>
              {/* panels float over the map on wide screens and stack under it on small ones */}
              <div className="relative isolate">
                <TrackingMap vehicles={shown} selected={selected} onSelect={setSel} tracking={tracking} depot={depot} trail={trail.length ? trail : tracking?.path || []} />
                {selected && (
                  <div className="grid gap-3 mt-3 md:grid-cols-2 lg:mt-0 lg:block lg:absolute lg:inset-0 lg:z-[1000] lg:pointer-events-none">
                    <div className="lg:absolute lg:left-3 lg:top-3 lg:w-64 lg:max-h-[616px] lg:overflow-auto"><TruckCard vehicle={selected} tracking={tracking} /></div>
                    <div className="lg:absolute lg:right-3 lg:top-3 lg:w-72 lg:max-h-[430px] lg:overflow-auto lg:pointer-events-auto"><LivePanel vehicle={selected} tracking={tracking} today={today} /></div>
                    <div className="md:col-span-2 lg:absolute lg:right-3 lg:bottom-6 lg:left-[280px]"><RouteHistory today={today} tracking={tracking} /></div>
                  </div>)}
              </div>
              <div className="flex flex-wrap gap-3 mt-3 text-xs">{Object.values(VEH_STATUS).map((s) => <Tone key={s.label} tone={s.tone}>{s.label}</Tone>)}<span className="text-muted">Green = planned route · black = GPS trail · dashed blue = still to drive · S = source · ⚑ = destination · dashed ring = simulated</span></div>
            </Card>
          <div className="grid gap-4 xl:grid-cols-3">
            <div className="space-y-4">
              <Card title={`Vehicles (${shown.length}/${fleet.length})`}>
                <input className="input mb-2" placeholder="Search vehicle, driver, device" aria-label="Search vehicles" value={filters.q} onChange={set('q')} />
                <div className="grid gap-2 mb-2">
                  <select className="input" aria-label="Filter by driver" value={filters.driver} onChange={set('driver')}><option value="">All drivers</option>{drivers.map((d) => <option key={d}>{d}</option>)}</select>
                  <select className="input" aria-label="Filter by status" value={filters.status} onChange={set('status')}><option value="">All statuses</option>{Object.entries(VEH_STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select>
                </div>
                <div className="max-h-96 overflow-auto">
                  {shown.length === 0 ? <Empty title="No vehicles match" /> : shown.map((v) => (
                    <button key={v.id} onClick={() => setSel(v.id === sel ? null : v.id)} className={`w-full text-left p-2 rounded-md border mb-2 ${v.id === sel ? 'border-emerald bg-tint' : 'border-line hover:bg-tint'}`}>
                      <div className="flex justify-between gap-2"><span className="font-medium text-sm">{v.reg_number}</span><Tone tone={VEH_STATUS[v.status].tone}>{VEH_STATUS[v.status].label}</Tone></div>
                      <div className="text-xs text-muted mt-1">{v.driver_name || 'No driver'} · {v.speed_kmh == null ? '—' : `${v.speed_kmh} km/h`} · {lastUpdate(v)}</div>
                      <div className="mt-1"><Tone tone={sourceOf(v.source).tone}>{sourceOf(v.source).label}</Tone></div>
                    </button>))}
                </div>
              </Card>
              {selected && (
                <Card title={selected.reg_number}>
                  <Row k="Driver" v={selected.driver_name || 'Unassigned'} /><Row k="Status" v={VEH_STATUS[selected.status].label} />
                  <Row k="Speed" v={selected.speed_kmh == null ? '—' : `${selected.speed_kmh} km/h`} /><Row k="Last GPS update" v={lastUpdate(selected)} />
                  <Row k="Signal" v={FIX_LABEL[selected.fix_status]} /><Row k="Satellites" v={selected.satellites ?? '—'} />
                  <Row k="Accuracy" v={selected.accuracy_m != null ? `${selected.accuracy_m} m` : selected.hdop != null ? `HDOP ${selected.hdop}` : '—'} />
                  <Row k="Tracker" v={selected.device_id || 'none'} />
                  <History vehicleId={selected.id} onTrail={setTrail} />
                </Card>)}
              <Weather />
            </div>
            <div className="xl:col-span-2 space-y-4">
              {tracking && <RouteCard t={tracking} />}
              {selected && !selected.route && <Card><Empty title="No assigned or active route for this vehicle" /></Card>}
            </div>
          </div>
          </div>);
      }}</Async>
    </>
  );
}
