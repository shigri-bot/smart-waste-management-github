import { useState } from 'react';
import useFetch from '../../hooks/useFetch';
import { get } from '../../services/api';
import { useSocketEvent } from '../../context/SocketContext';
import { Async, Empty, PageHeader, LoadingGrid } from '../../components/Ui';
import BinTile from '../../components/BinGauge';
import { STATUS_LABEL, STATUS_ORDER } from '../../utils/format';

export default function Monitoring() {
  const [filter, setFilter] = useState('');
  const q = useFetch(() => get('/bins', { active: true }));
  // merge live socket updates straight into state - no refetch needed
  useSocketEvent('bin:update', (p) => q.setData((rows) => (rows || []).map((b) => (b.id === p.id ? { ...b, waste_level: p.waste_level, status: p.status, last_reading_at: p.last_reading_at || b.last_reading_at, sensor_simulated: p.is_simulated ?? b.sensor_simulated } : b))));
  return (
    <>
      <PageHeader title="Live monitoring" subtitle="Updates arrive as sensors report; no refresh needed"
        actions={<select className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by status"><option value="">All statuses</option>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>} />
      <Async q={q} skeleton={<LoadingGrid n={6} h="h-24" />}>{(rows) => {
        const list = rows.filter((b) => !filter || b.status === filter);
        const counts = STATUS_ORDER.map((s) => [s, rows.filter((b) => b.status === s).length]).filter(([, n]) => n);
        return (<>
          <div className="flex flex-wrap gap-2 mb-4">{counts.map(([s, n]) => <button key={s} onClick={() => setFilter(filter === s ? '' : s)} className={`badge st-${s} ${filter === s ? 'ring-2 ring-current' : ''}`}>{STATUS_LABEL[s]}: {n}</button>)}</div>
          {list.length === 0 ? <Empty title="No bins match this filter" /> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map((b) => <BinTile key={b.id} bin={b} />)}</div>}
        </>);
      }}</Async>
    </>
  );
}
