import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Bell, LayoutDashboard, Trash2, Activity, Users, Truck, Route as RouteIcon, Brain, CalendarDays, ClipboardCheck, BellRing,
  BarChart3, Navigation, Settings as Cog, LogOut, Menu, Moon, Sun, Search, Map as MapIcon, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSocket, useSocketEvent } from '../context/SocketContext';
import { useToast } from '../context/ToastContext';
import { get, put } from '../services/api';
import { ago, fmtDateTime } from '../utils/format';
import { PriorityBadge } from '../components/Ui';
import { PAGE_PERM, roleLabel } from '../utils/nav';

const NAV = [
  ['/admin', 'Overview', LayoutDashboard, true], ['/admin/bins', 'Bin Management', Trash2], ['/admin/monitoring', 'Live Monitoring', Activity],
  ['/admin/map', 'Interactive Map', MapIcon], ['/admin/employees', 'Employees', Users], ['/admin/vehicles', 'Vehicles', Truck],
  ['/admin/tracking', 'Vehicle Tracking', Navigation], ['/admin/routes', 'Collection Routes', RouteIcon], ['/admin/predictions', 'AI Predictions', Brain], ['/admin/schedules', 'Collection Schedules', CalendarDays],
  ['/admin/collections', 'Waste Collection', ClipboardCheck], ['/admin/alerts', 'Alerts & Notifications', BellRing],
  ['/admin/reports', 'Reports & Analytics', BarChart3], ['/admin/users', 'Users & Access', ShieldCheck], ['/admin/settings', 'Settings', Cog],
];

function Clock() {
  const [t, setT] = useState(new Date());
  useEffect(() => { const i = setInterval(() => setT(new Date()), 30000); return () => clearInterval(i); }, []);
  return <span className="hidden lg:block text-sm text-muted">{t.toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>;
}

export function NotificationBell({ base }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const nav = useNavigate();
  const load = () => get('/notifications').then(setItems).catch(() => {});
  useEffect(() => { load(); }, []);
  useSocketEvent('notification:new', load);
  const unread = items.filter((n) => !n.read_at).length;
  const markAll = async () => { await put('/notifications/read'); load(); };
  return (
    <div className="relative">
      <button className="btn relative" onClick={() => setOpen(!open)} aria-label={`Notifications, ${unread} unread`} aria-expanded={open}>
        <Bell size={16} />{unread > 0 && <span className="absolute -top-1.5 -right-1.5 text-[10px] rounded-full bg-[rgb(var(--st-critical))] text-white px-1.5">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 card shadow-xl z-40 max-h-96 overflow-auto">
          <div className="flex justify-between items-center px-3 py-2 border-b border-line"><strong className="text-sm">Notifications</strong>
            {unread > 0 && <button className="text-xs underline" onClick={markAll}>Mark all read</button>}</div>
          {items.length === 0 ? <p className="p-4 text-sm text-muted">No notifications yet.</p> : items.slice(0, 12).map((n) => (
            <button key={n.id} className={`block w-full text-left px-3 py-2 border-b border-line/60 hover:bg-tint ${n.read_at ? 'opacity-60' : ''}`}
              onClick={async () => { await put(`/notifications/${n.id}/read`); setOpen(false); nav(base); load(); }}>
              <div className="flex items-center gap-2"><PriorityBadge priority={n.priority} /><span className="text-xs text-muted">{ago(n.created_at)}</span></div>
              <div className="text-sm mt-1">{n.message}</div>
            </button>))}
        </div>)}
    </div>
  );
}

export default function AdminLayout() {
  const { user, logout, can } = useAuth();
  const { dark, toggle } = useTheme();
  const { connected } = useSocket();
  const toast = useToast();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  useSocketEvent('alert:new', (a) => toast.error(`New ${a.priority} alert: ${a.message}`));

  return (
    <div className="min-h-screen lg:flex">
      <aside className={`${open ? 'flex' : 'hidden'} lg:flex fixed lg:sticky top-0 z-30 h-screen w-64 shrink-0 flex-col bg-forest text-white p-3`}>
        <div className="px-3 py-3 mb-2"><div className="font-display text-xl font-bold leading-tight">Smart Waste</div><div className="text-xs text-white/60">Islamabad operations</div></div>
        <nav className="flex-1 overflow-y-auto space-y-0.5" onClick={() => setOpen(false)}>
          {NAV.filter(([to]) => can(PAGE_PERM[to])).map(([to, label, Icon, end]) => <NavLink key={to} to={to} end={end} className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}><Icon size={17} />{label}</NavLink>)}
        </nav>
        <button className="navlink w-full" onClick={logout}><LogOut size={17} />Logout</button>
      </aside>
      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-20 bg-bg/90 backdrop-blur border-b border-line px-4 py-2.5 flex items-center gap-3">
          <button className="btn lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu"><Menu size={16} /></button>
          <form className={`relative flex-1 max-w-md ${can('bins.view') ? '' : 'invisible'}`} onSubmit={(e) => { e.preventDefault(); nav(`/admin/bins?q=${encodeURIComponent(q)}`); }}>
            <Search size={15} className="absolute left-3 top-2.5 text-muted" />
            <input className="input pl-9" placeholder="Search bins by name, code or location" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search bins" />
          </form>
          <Clock />
          <span className={`badge ${connected ? 'tone-ok' : 'tone-neutral'}`} title="Live updates connection">{connected ? 'Live' : 'Offline'}</span>
          <button className="btn" onClick={toggle} aria-label="Toggle dark mode">{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
          {can('alerts.view') && <NotificationBell base="/admin/alerts" />}
          <NavLink to="/admin/profile" className="flex items-center gap-2 text-sm"><span className="hidden sm:block text-right leading-tight"><span className="block font-medium">{user.full_name}</span><span className="block text-xs text-muted">{roleLabel(user.role)}</span></span></NavLink>
        </header>
        <main className="p-4 lg:p-6 max-w-[1500px]"><Outlet /></main>
      </div>
    </div>
  );
}
