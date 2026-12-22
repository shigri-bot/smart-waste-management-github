import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import useFetch from '../../hooks/useFetch';
import { get } from '../../services/api';
import { useSocketEvent } from '../../context/SocketContext';
import { Async, Card, Empty, PageHeader, PriorityBadge, SimTag, Stat, StatusBadge, Tone } from '../../components/Ui';
import { CHART, STATUS_LABEL, ago, cap, pct } from '../../utils/format';

const grid = <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />;
const ax = { stroke: 'rgb(var(--muted))', fontSize: 11 };
const tip = <Tooltip contentStyle={{ background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 }} />;
const ChartBox = ({ title, note, data, children, action, h = 220 }) => (
  <Card title={title} action={action}>{data?.length ? <div style={{ height: h }}><ResponsiveContainer>{children}</ResponsiveContainer></div> : <Empty title="No data yet" hint={note} />}</Card>
);
const COMP = { collected: 'ok', failed: 'bad', pending: 'neutral', assigned: 'info', in_progress: 'warn', rescheduled: 'neutral' };

export default function Dashboard() {
  const [range, setRange] = useState('daily');
  const q = useFetch(() => get('/dashboard/admin'));
  const timer = useRef();
  const refresh = () => { clearTimeout(timer.current); timer.current = setTimeout(q.reload, 1500); };
  useSocketEvent('bin:update', refresh); useSocketEvent('alert:new', refresh); useSocketEvent('collection:update', refresh);

  return (
    <>
      <PageHeader title="Overview" subtitle="Live figures from the database and sensors" />
      <Async q={q}>{(d) => {
        const c = d.cards;
        const pie = d.statusDist.map((s) => ({ name: STATUS_LABEL[s.status], value: s.count, status: s.status }));
        const statusColor = (s) => `rgb(var(--st-${s}))`;
        return (
          <div className="space-y-5">
            {Number(c.simulated_sensors) > 0 && (
              <div className="card p-3 text-sm tone-warn" style={{ borderLeft: '4px solid rgb(var(--c))' }}>
                <strong>{c.simulated_sensors} simulated demo sensor(s)</strong> are registered{Number(c.hardware_sensors) ? `, alongside ${c.hardware_sensors} hardware device(s)` : ' and no hardware devices yet'}. Simulated readings are labelled wherever they appear.
              </div>)}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Total bins" value={c.total_bins} tone="info" />
              <Stat label="Active bins" value={c.active_bins} hint={`${c.offline_bins} offline`} tone="ok" />
              <Stat label="Full bins" value={c.full_bins} tone="warn" />
              <Stat label="Critical / overflowing" value={c.critical_bins} tone="bad" />
              <Stat label="Employees" value={c.employees} tone="info" />
              <Stat label="Available vehicles" value={c.available_vehicles} tone="ok" />
              <Stat label="Pending collections" value={c.pending_collections} tone="warn" />
              <Stat label="Completed collections" value={c.completed_collections} tone="ok" />
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <Card title="Needs attention now" action={<Link className="text-sm underline" to="/admin/monitoring">All bins</Link>} className="xl:col-span-1">
                {d.attention.length === 0 ? <Empty title="No bins above the warning level" /> : d.attention.map((b) => (
                  <Link key={b.id} to={`/admin/bins/${b.id}`} className="flex items-center justify-between py-2 border-b border-line/60 last:border-0 hover:bg-tint px-1 rounded">
                    <div><div className="text-sm font-medium">{b.name}</div><div className="text-xs text-muted">{b.bin_code} · {ago(b.last_reading_at)}</div></div>
                    <div className="flex items-center gap-2"><StatusBadge status={b.status} /><span className="font-display font-bold">{pct(b.waste_level)}</span></div>
                  </Link>))}
              </Card>
              <Card title="Active alerts" action={<Link className="text-sm underline" to="/admin/alerts">Open center</Link>}>
                {d.alerts.length === 0 ? <Empty title="No open alerts" /> : d.alerts.map((a) => (
                  <div key={a.id} className="py-2 border-b border-line/60 last:border-0"><div className="flex items-center gap-2"><PriorityBadge priority={a.priority} /><span className="text-xs text-muted">{ago(a.created_at)}</span></div><div className="text-sm mt-1">{a.message}</div></div>))}
              </Card>
              <Card title="Collections in progress" action={<Link className="text-sm underline" to="/admin/routes">Routes</Link>}>
                {d.ongoing.length === 0 ? <Empty title="No route is running" hint="Routes appear here once a driver starts them." /> : d.ongoing.map((r) => (
                  <div key={r.id} className="py-2 border-b border-line/60 last:border-0"><div className="text-sm font-medium">{r.reg_number} · {r.driver}</div>
                    <div className="h-2 rounded bg-line mt-1.5"><div className="h-2 rounded bg-emerald" style={{ width: `${(r.done / Math.max(1, r.total)) * 100}%` }} /></div>
                    <div className="text-xs text-muted mt-1">{r.done} of {r.total} stops done</div></div>))}
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <ChartBox title="Waste level, last 24 hours (all bins)" data={d.levelTrend} note="Appears once sensors have reported.">
                <LineChart data={d.levelTrend}>{grid}<XAxis dataKey="label" {...ax} /><YAxis domain={[0, 100]} unit="%" {...ax} />{tip}<Legend />
                  <Line name="Average" dataKey="avg_level" stroke={CHART[0]} dot={false} strokeWidth={2} /><Line name="Highest bin" dataKey="max_level" stroke={CHART[2]} dot={false} strokeWidth={2} /></LineChart>
              </ChartBox>
              <ChartBox title={`Collections, ${{ daily: 'last 30 days', weekly: 'last 12 weeks (ISO)', monthly: 'last 6 months' }[range]}`} data={{ daily: d.collectionsDaily, weekly: d.collectionsWeekly, monthly: d.collectionsMonthly }[range]} note="Completed pickups will show here."
                action={<select className="input w-auto py-1 text-sm" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Collections range"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>}>
                <BarChart data={{ daily: d.collectionsDaily, weekly: d.collectionsWeekly, monthly: d.collectionsMonthly }[range]}>{grid}<XAxis dataKey="label" {...ax} interval={range === 'daily' ? 4 : 0} /><YAxis allowDecimals={false} {...ax} />{tip}<Legend />
                  <Bar name="Collected" dataKey="collected" stackId="a" fill={CHART[0]} /><Bar name="Failed" dataKey="failed" stackId="a" fill={CHART[2]} /></BarChart>
              </ChartBox>
              <ChartBox title="Bin status distribution" data={pie} note="No bins registered.">
                <PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>{pie.map((p) => <Cell key={p.status} fill={statusColor(p.status)} />)}</Pie>{tip}<Legend /></PieChart>
              </ChartBox>
              <ChartBox title="Collection completion" data={d.completion} note="No collections recorded yet.">
                <BarChart data={d.completion.map((x) => ({ ...x, name: cap(x.status) }))} layout="vertical">{grid}<XAxis type="number" allowDecimals={false} {...ax} /><YAxis dataKey="name" type="category" width={90} {...ax} />{tip}
                  <Bar dataKey="count" fill={CHART[0]}>{d.completion.map((x) => <Cell key={x.status} fill={`rgb(var(--st-${x.status === 'collected' ? 'normal' : x.status === 'failed' ? 'critical' : 'offline'}))`} />)}</Bar></BarChart>
              </ChartBox>
              <ChartBox title="Estimated waste generated (liters/day)" data={d.generation} note="Derived from level increases between readings; excludes collection drops.">
                <AreaChart data={d.generation}>{grid}<XAxis dataKey="label" {...ax} /><YAxis {...ax} />{tip}<Area dataKey="liters" name="Liters" stroke={CHART[0]} fill={CHART[0]} fillOpacity={0.25} /></AreaChart>
              </ChartBox>
              <ChartBox title="Vehicle utilization" data={d.vehicleUtil} note="Add vehicles and complete routes to see utilization.">
                <BarChart data={d.vehicleUtil}>{grid}<XAxis dataKey="reg_number" {...ax} /><YAxis allowDecimals={false} {...ax} />{tip}<Legend />
                  <Bar name="Completed routes" dataKey="completed_routes" fill={CHART[0]} /><Bar name="Planned km (est.)" dataKey="km" fill={CHART[4]} /></BarChart>
              </ChartBox>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Predicted average fill level (estimate)">
                {d.predictedTrend.length > 1 && d.predictedTrend[0].level != null ? (
                  <div style={{ height: 220 }}><ResponsiveContainer><LineChart data={d.predictedTrend}>{grid}<XAxis dataKey="label" {...ax} /><YAxis domain={[0, 100]} unit="%" {...ax} />{tip}
                    <Line dataKey="level" name="Predicted average" stroke={CHART[1]} strokeDasharray="6 4" strokeWidth={2} /></LineChart></ResponsiveContainer></div>
                ) : <Empty title="No predictions yet" hint="Open AI Predictions and run them once. Needs the AI service running." />}
                <p className="text-xs text-muted mt-2">Dashed = estimated by the AI service (trained model or labelled baseline), not measured.</p>
              </Card>
              <Card title="Latest sensor readings">
                {d.latest.length === 0 ? <Empty title="No readings yet" hint="Start the simulator or power up an ESP32." /> : (
                  <table className="w-full"><tbody>{d.latest.map((r, i) => (
                    <tr key={i}><td className="td">{r.bin_code}</td><td className="td">{Number(r.waste_level).toFixed(0)}% <span className="text-xs text-muted">({Number(r.distance_cm).toFixed(0)} cm)</span></td><td className="td"><SimTag simulated={r.is_simulated} /></td><td className="td text-muted">{ago(r.recorded_at)}</td></tr>))}</tbody></table>)}
              </Card>
            </div>
          </div>);
      }}</Async>
    </>
  );
}
