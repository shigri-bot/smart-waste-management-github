import { useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import useFetch from '../../hooks/useFetch';
import { get } from '../../services/api';
import DataTable from '../../components/DataTable';
import { Async, Card, Empty, PageHeader } from '../../components/Ui';
import { CHART, cap } from '../../utils/format';
import { downloadCSV, downloadPDF } from '../../utils/export';

const TYPES = [['summary', 'Operations summary'], ['bin_status', 'Bin status distribution'], ['collections_daily', 'Daily collection activity'], ['collections_weekly', 'Weekly collection performance'],
  ['collections_monthly', 'Monthly collection performance'], ['employee_performance', 'Employee performance'], ['vehicle_utilization', 'Vehicle utilization'],
  ['prediction_accuracy', 'AI prediction accuracy'], ['sensor_connectivity', 'Sensor connectivity'], ['collection_efficiency', 'Collection efficiency']];
const iso = (d) => d.toISOString().slice(0, 10);

export default function Reports() {
  const [type, setType] = useState('summary');
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 864e5))); const [to, setTo] = useState(iso(new Date()));
  const [search, setSearch] = useState('');
  const q = useFetch(() => get(`/reports/${type}`, { from, to }), [type, from, to]);
  return (
    <>
      <PageHeader title="Reports & analytics" subtitle="Generated from live database records" actions={q.data && (<>
        <button className="btn" onClick={() => downloadCSV(`${type}-${to}.csv`, q.data.columns, q.data.rows)}><Download size={15} />CSV</button>
        <button className="btn" onClick={() => downloadPDF(`${type}-${to}.pdf`, q.data.title, `${q.data.from} to ${q.data.to} · generated ${new Date(q.data.generated_at).toLocaleString()}`, q.data.columns, q.data.rows)}><FileText size={15} />PDF</button>
        <button className="btn" onClick={() => window.print()}><Printer size={15} />Print</button></>)} />
      <div className="flex flex-wrap gap-3 mb-4 no-print">
        <select className="input max-w-xs" value={type} onChange={(e) => setType(e.target.value)} aria-label="Report">{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <input className="input max-w-[160px]" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
        <input className="input max-w-[160px]" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        <input className="input max-w-xs" placeholder="Search rows" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search rows" />
      </div>
      <Async q={q}>{(r) => {
        const rows = search ? r.rows.filter((x) => JSON.stringify(Object.values(x)).toLowerCase().includes(search.toLowerCase())) : r.rows;
        return (
          <div className="space-y-4">
            <div><h2 className="text-lg font-semibold">{r.title}</h2><p className="text-xs text-muted">{r.from} to {r.to}. Date range applies to time-based reports.</p></div>
            {r.summary && Object.keys(r.summary).length > 0 && type !== 'summary' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{Object.entries(r.summary).map(([k, v]) => <div key={k} className="card p-3"><div className="text-xs text-muted">{cap(k)}</div><div className="font-display text-2xl font-bold">{v}</div></div>)}</div>)}
            {r.chart && r.rows.length > 0 && (
              <Card><div style={{ height: 260 }}><ResponsiveContainer>
                {r.chart.type === 'pie' ? (
                  <PieChart><Pie data={r.chart.series} dataKey="count" nameKey={r.chart.x} outerRadius={90} label>{r.chart.series.map((s, i) => <Cell key={i} fill={CHART[i % CHART.length]} />)}</Pie><Tooltip /><Legend /></PieChart>
                ) : (
                  <BarChart data={r.rows}><CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" /><XAxis dataKey={r.chart.x} stroke="rgb(var(--muted))" fontSize={11} /><YAxis stroke="rgb(var(--muted))" fontSize={11} allowDecimals={false} /><Tooltip /><Legend />
                    {r.chart.series.map((s, i) => <Bar key={s} dataKey={s} name={cap(s)} fill={CHART[i % CHART.length]} />)}</BarChart>)}
              </ResponsiveContainer></div></Card>)}
            <Card><DataTable pageSize={15} rows={rows} columns={r.columns.map((c) => ({ ...c, render: (row) => (row[c.key] == null ? '—' : /_at$/.test(c.key) ? new Date(row[c.key]).toLocaleString() : String(row[c.key])) }))} empty={<Empty title="No data for this report" hint="Try a wider date range." />} /></Card>
          </div>);
      }}</Async>
    </>
  );
}
