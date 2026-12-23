import { useState } from 'react';
import useFetch from '../../hooks/useFetch';
import { get } from '../../services/api';
import { useSocketEvent } from '../../context/SocketContext';
import { Async, Card, PageHeader } from '../../components/Ui';
import MapView from '../../components/MapView';
import { STATUS_LABEL, STATUS_ORDER } from '../../utils/format';

export default function MapPage() {
  const [showRoutes, setShowRoutes] = useState(true);
  const q = useFetch(async () => {
    const [bins, vehicles, routes, settings] = await Promise.all([get('/bins', { active: true }), get('/vehicles').catch(() => []), get('/routes').catch(() => []), get('/settings/public')]);
    return { bins, vehicles, routes: routes.filter((r) => ['assigned', 'in_progress'].includes(r.status)), settings };
  });
  useSocketEvent('bin:update', (p) => q.setData((d) => d && ({ ...d, bins: d.bins.map((b) => (b.id === p.id ? { ...b, waste_level: p.waste_level, status: p.status } : b)) })));
  useSocketEvent('vehicle:update', (p) => q.setData((d) => d && ({ ...d, vehicles: d.vehicles.map((v) => (v.id === p.id ? { ...v, last_lat: p.lat, last_lng: p.lng, location_source: p.source, last_location_at: p.last_location_at || new Date().toISOString() } : v)) })));
  return (
    <>
      <PageHeader title="Interactive map" subtitle="All active bins, vehicles with a known position, and assigned routes"
        actions={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showRoutes} onChange={(e) => setShowRoutes(e.target.checked)} />Show assigned routes</label>} />
      <Async q={q}>{(d) => (
        <Card>
          <MapView bins={d.bins} vehicles={d.vehicles} routes={showRoutes ? d.routes : []} depot={{ lat: Number(d.settings.depot_lat), lng: Number(d.settings.depot_lng) }} height={560} />
          <div className="flex flex-wrap gap-3 mt-3 text-xs">{STATUS_ORDER.map((s) => <span key={s} className={`badge st-${s}`}>{STATUS_LABEL[s]}</span>)}<span className="text-muted">Square pin = vehicle · dashed line = stop sequence (not road geometry)</span></div>
          {d.vehicles.every((v) => v.last_lat == null) && <p className="text-sm text-muted mt-2">No vehicle has reported a position yet. Drivers share GPS from the route page, or use “Simulate position” on the Vehicles page (clearly labelled).</p>}
        </Card>)}</Async>
    </>
  );
}
