import { Link } from 'react-router-dom';
import useFetch from '../../hooks/useFetch';
import { get } from '../../services/api';
import { Async, Card, Empty, PageHeader, Stat } from '../../components/Ui';
import { fmtDate } from '../../utils/format';

export default function EmpDashboard() {
  const q = useFetch(async () => { const [d, routes] = await Promise.all([get('/dashboard/employee'), get('/routes')]); return { ...d, active: routes.find((r) => ['in_progress', 'assigned'].includes(r.status)) }; });
  return (
    <>
      <PageHeader title="Today" subtitle="Your assigned work" />
      <Async q={q}>{(d) => (
        <div className="space-y-4">
          {d.active ? (
            <Link to={`/employee/routes/${d.active.id}`} className="card p-4 block bg-forest text-white border-0">
              <div className="text-sm text-white/70">{d.active.status === 'in_progress' ? 'Route in progress' : 'Route ready to start'}</div>
              <div className="font-display text-xl font-bold">{d.active.name}</div>
              <div className="text-sm mt-1">{d.active.stops.filter((s) => s.status === 'pending').length} stops left · ≈{d.active.total_distance_km} km (estimate)</div>
            </Link>) : <Card><Empty title="No route assigned right now" hint="Your administrator will assign one when bins need collecting." /></Card>}
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Active routes" value={d.cards.active_routes} /><Stat label="Pending tasks" value={d.cards.pending_tasks} tone="warn" />
            <Stat label="Collected today" value={d.cards.collected_today} tone="ok" /><Stat label="Collected overall" value={d.cards.collected_total} tone="ok" />
          </div>
          <Card title="Your vehicle">{d.vehicle ? <div className="text-sm"><strong>{d.vehicle.reg_number}</strong> · {d.vehicle.vehicle_type} · {d.vehicle.capacity_liters} L</div> : <p className="text-sm text-muted">No vehicle assigned.</p>}</Card>
          <Card title="Upcoming schedule">{d.next_schedules.length === 0 ? <p className="text-sm text-muted">Nothing scheduled.</p> : d.next_schedules.map((s) => (
            <div key={s.id} className="py-2 border-b border-line/60 last:border-0 text-sm"><strong>{fmtDate(s.collection_date)}</strong> {s.slot_label && `· ${s.slot_label} (${s.start_time.slice(0, 5)})`}{s.notes && <div className="text-muted">{s.notes}</div>}</div>))}</Card>
        </div>)}</Async>
    </>
  );
}
