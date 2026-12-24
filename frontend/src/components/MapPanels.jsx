import { useState } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceDot } from 'recharts';
import { get } from '../services/api';
import { VEH_STATUS, sourceOf, lastUpdate } from '../utils/tracking';
import { describeLocation, km } from '../utils/mapView';

const panel = 'pointer-events-auto rounded-lg bg-[#182230]/95 text-white shadow-lg border border-white/10';
const Line_ = ({ k, v }) => <div className="flex justify-between gap-3 px-3 py-1.5 border-t border-white/10 text-sm"><span className="text-white/60">{k}</span><span className="font-semibold text-right">{v}</span></div>;
const speedOf = (v) => (v.speed_kmh == null ? '—' : `${v.speed_kmh} km/h`);

/** Your own photo: frontend/public/vehicles/<REG NUMBER>.jpg. Until then a drawing is shown. */
function TruckPhoto({ reg }) {
  const [missing, setMissing] = useState(null);
  if (missing !== reg) return <img src={`/vehicles/${encodeURIComponent(reg)}.jpg`} alt={`Truck ${reg}`} onError={() => setMissing(reg)} className="w-full h-28 object-cover rounded-t-lg" />;
  return (
    <svg viewBox="0 0 240 110" className="w-full h-28 rounded-t-lg bg-slate-200" role="img" aria-label="Truck drawing">
      <rect x="92" y="18" width="128" height="62" rx="6" fill="#1f9d4d" /><path d="M118 18v62M150 18v62M182 18v62" stroke="#15803d" strokeWidth="4" />
      <path d="M28 80V46q2-14 16-16h38q6 0 6 6v44z" fill="#f8fafc" stroke="#94a3b8" /><path d="M36 50q2-12 12-13h30v20H36z" fill="#334155" />
      <rect x="24" y="78" width="198" height="8" rx="3" fill="#475569" />
      {[54, 160, 194].map((x) => <g key={x}><circle cx={x} cy="88" r="14" fill="#1e293b" /><circle cx={x} cy="88" r="6" fill="#cbd5e1" /></g>)}
    </svg>
  );
}

export function TruckCard({ vehicle, tracking }) {
  return (
    <div className={panel}>
      <TruckPhoto reg={vehicle.reg_number} />
      <Line_ k="Truck ID" v={vehicle.reg_number} />
      <Line_ k="Driver" v={vehicle.driver_name || 'Unassigned'} />
      <Line_ k="Status" v={VEH_STATUS[vehicle.status].label} />
      <Line_ k="Speed" v={<span className="text-yellow-300">{speedOf(vehicle)}</span>} />
      <Line_ k="Location" v={describeLocation(vehicle, tracking)} />
      <Line_ k="Next stop" v={tracking?.next ? tracking.next.name : '—'} />
      <Line_ k="Distance to it" v={km(tracking?.next?.km)} />
    </div>
  );
}

export function LivePanel({ vehicle, tracking, today }) {
  const [street, setStreet] = useState(null);
  const here = `${vehicle.id}:${vehicle.lat?.toFixed(3)},${vehicle.lng?.toFixed(3)}`;
  const lookup = async () => {
    try { const r = await get('/geo/reverse', { lat: vehicle.lat, lng: vehicle.lng }); setStreet({ here, text: r.name || 'No address found' }); }
    catch (e) { setStreet({ here, text: e.friendly }); }
  };
  const p = tracking?.progress;
  const dest = tracking?.stops.filter((s) => s.lat != null).at(-1);
  return (
    <div className={panel}>
      <div className="px-3 py-2 flex justify-between items-center"><span className="font-bold">LIVE Tracking</span><span className="text-xs text-white/60">{lastUpdate(vehicle)} · {sourceOf(vehicle.source).label}</span></div>
      <Line_ k="Current location" v={describeLocation(vehicle, tracking)} />
      {vehicle.lat != null && (
        <div className="px-3 pb-1 text-xs text-right">
          {street?.here === here ? <span className="text-white/70">{street.text} · © OpenStreetMap</span> : <button className="underline text-white/70" onClick={lookup}>Show street name</button>}
        </div>)}
      <Line_ k="Speed" v={speedOf(vehicle)} />
      <Line_ k="Distance today" v={today?.fixes ? `${today.distance_km} km${today.simulated ? ' (simulated)' : ''}` : '—'} />
      <Line_ k="Stops completed" v={p ? `${p.completed} of ${p.total}` : '—'} />
      {tracking && <>
        <Line_ k="Source" v={tracking.depot.name} />
        <Line_ k="Destination" v={dest ? dest.name : '—'} />
        <Line_ k="Total trip" v={km(tracking.planned?.km)} />
        <Line_ k="Remaining" v={tracking.remaining ? `${km(tracking.remaining.km)}${tracking.remaining.duration_min != null ? ` · ≈${tracking.remaining.duration_min} min` : ''}` : '—'} />
        <div className="px-3 py-1.5 border-t border-white/10 text-xs text-white/60">{(tracking.planned?.method === 'osrm-road-estimate') ? 'Road distances from OSRM, no traffic. Trip ends back at the depot.' : 'Straight-line estimate: road routing is unavailable. Trip ends back at the depot.'}</div>
      </>}
    </div>
  );
}

export function RouteHistory({ today, tracking }) {
  const data = (today?.series || []).map((p) => ({ t: new Date(p.at).getTime(), speed: p.speed_kmh }));
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const marks = data.length ? (tracking?.stops || []).filter((s) => s.done_at).map((s) => {
    const t = new Date(s.done_at).getTime();
    return { ...s, t, x: Math.min(Math.max(t, data[0].t), data.at(-1).t), speed: data.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)).speed };
  }).filter((s) => s.t >= data[0].t - 300000 && s.t <= data.at(-1).t + 300000) : [];
  return (
    <div className={`${panel} p-2`}>
      <div className="text-sm font-semibold px-1">Route history <span className="text-xs font-normal text-white/60">speed today, km/h · red = stop done{today?.simulated ? ' · SIMULATED' : ''}</span></div>
      {data.length < 2 ? <p className="text-xs text-white/60 px-1 py-6">No movement recorded today.</p> : (
        <div className="h-24">
          <ResponsiveContainer>
            <LineChart data={data} margin={{ top: 8, right: 8, left: -28, bottom: 0 }}>
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={time} tick={{ fill: '#94a3b8', fontSize: 10 }} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} />
              <Tooltip labelFormatter={time} formatter={(v) => [`${v} km/h`, 'Speed']} contentStyle={{ color: '#0f172a', fontSize: 12 }} />
              <Line dataKey="speed" stroke="#4ade80" strokeWidth={2} dot={false} isAnimationActive={false} />
              {marks.map((s) => <ReferenceDot key={s.id} x={s.x} y={s.speed} r={5} fill="#ef4444" stroke="#fff" />)}
            </LineChart>
          </ResponsiveContainer>
        </div>)}
    </div>
  );
}
