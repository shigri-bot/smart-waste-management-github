import { useState } from 'react';
import useFetch from '../../hooks/useFetch';
import { get, put } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useSocketEvent } from '../../context/SocketContext';
import DataTable from '../../components/DataTable';
import { Async, Card, Empty, PageHeader, PriorityBadge, Tabs, Tone } from '../../components/Ui';
import { cap, fmtDateTime } from '../../utils/format';

const DTONE = { sent: 'ok', failed: 'bad', skipped: 'neutral', pending: 'warn' };
export default function Alerts() {
  const { can } = useAuth(); const manage = can('alerts.manage');
  const toast = useToast();
  const [tab, setTab] = useState('open');
  const alerts = useFetch(() => get('/alerts'));
  const notifs = useFetch(() => get('/notifications'));
  useSocketEvent('alert:new', () => { alerts.reload(); notifs.reload(); });
  useSocketEvent('alert:resolved', () => alerts.reload());
  const act = async (a, status) => { try { await put(`/alerts/${a.id}`, { status }); toast.success(`Alert #${a.id} ${status}`); alerts.reload(); } catch (e) { toast.error(e.friendly); } };
  const markAll = async () => { await put('/notifications/read'); notifs.reload(); };

  const cols = [
    { key: 'id', label: 'Alert', render: (a) => `#${a.id}` }, { key: 'priority', label: 'Priority', render: (a) => <PriorityBadge priority={a.priority} /> },
    { key: 'type', label: 'Type', render: (a) => cap(a.type) },
    { key: 'bin_name', label: 'Bin / vehicle', render: (a) => (a.reg_number ? <div>Vehicle {a.reg_number}</div> : a.bin_code ? <div><div>{a.bin_name} <span className="text-muted">({a.bin_code})</span></div><div className="text-xs text-muted">{a.location_text}</div></div> : '—') },
    { key: 'waste_level', label: 'Level', render: (a) => (a.waste_level == null ? '—' : `${Number(a.waste_level).toFixed(0)}%`) },
    { key: 'message', label: 'Message' }, { key: 'created_at', label: 'Raised', render: (a) => fmtDateTime(a.created_at) },
    { key: 'deliveries', label: 'SMS / email', sortable: false, render: (a) => <div className="flex flex-col gap-1">{a.deliveries.length === 0 ? '—' : [...new Map(a.deliveries.map((d) => [d.channel, d])).values()].map((d) => <span key={d.channel} title={d.detail}><Tone tone={DTONE[d.status]}>{d.channel} {d.status}</Tone></span>)}</div> },
    { key: 'status', label: 'Status', render: (a) => cap(a.status) },
    { key: 'act', label: '', sortable: false, render: (a) => a.status === 'resolved' || !manage ? null : (<div className="flex gap-1">
      {a.status === 'open' && <button className="btn btn-sm" onClick={() => act(a, 'acknowledged')}>Acknowledge</button>}<button className="btn btn-sm" onClick={() => act(a, 'resolved')}>Resolve</button></div>) },
  ];
  return (
    <>
      <PageHeader title="Alerts & notifications" subtitle="Duplicate notifications are held back by the cooldown in Settings" />
      <Async q={alerts}>{(rows) => {
        const by = { open: rows.filter((a) => a.status !== 'resolved'), critical: rows.filter((a) => a.priority === 'critical' && a.status !== 'resolved'), resolved: rows.filter((a) => a.status === 'resolved') };
        const unread = (notifs.data || []).filter((n) => !n.read_at);
        const show = tab === 'unread' ? null : tab === 'history' ? rows : by[tab];
        return (<>
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'open', label: 'Open', count: by.open.length }, { value: 'unread', label: 'Unread notifications', count: unread.length }, { value: 'critical', label: 'Critical', count: by.critical.length },
            { value: 'resolved', label: 'Resolved', count: by.resolved.length }, { value: 'history', label: 'History', count: rows.length }]} />
          <Card>{tab === 'unread' ? (
            unread.length === 0 ? <Empty title="You are all caught up" /> : (<><div className="flex justify-end mb-2"><button className="btn btn-sm" onClick={markAll}>Mark all read</button></div>
              {unread.map((n) => <div key={n.id} className="py-2 border-b border-line/60 flex gap-3 items-start"><PriorityBadge priority={n.priority} /><div className="flex-1 text-sm">{n.message}</div><span className="text-xs text-muted">{fmtDateTime(n.created_at)}</span></div>)}</>)
          ) : <DataTable rows={show} columns={cols} empty={<Empty title="Nothing in this view" />} />}</Card>
        </>);
      }}</Async>
    </>
  );
}
