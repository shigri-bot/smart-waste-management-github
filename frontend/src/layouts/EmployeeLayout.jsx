import { NavLink, Outlet } from 'react-router-dom';
import { Home, Route as RouteIcon, ListChecks, CalendarDays, History as Hist, User, LogOut, Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useSocketEvent } from '../context/SocketContext';
import { NotificationBell } from './AdminLayout';

const TABS = [['/employee', 'Home', Home, true], ['/employee/routes', 'Routes', RouteIcon], ['/employee/tasks', 'Tasks', ListChecks],
  ['/employee/schedule', 'Schedule', CalendarDays], ['/employee/history', 'History', Hist], ['/employee/profile', 'Profile', User]];

export default function EmployeeLayout() {
  const { user, logout } = useAuth();
  const { dark, toggle } = useTheme();
  const toast = useToast();
  useSocketEvent('route:assigned', (p) => { if (p.employee_id === user.employee_id) toast.info('A new route was assigned to you.'); });
  return (
    <div className="min-h-screen pb-20 md:pb-0">
      <header className="sticky top-0 z-20 bg-forest text-white px-4 py-3 flex items-center gap-3">
        <div className="flex-1"><div className="font-display font-bold leading-tight">Smart Waste</div><div className="text-xs text-white/60">{user.full_name} · Driver</div></div>
        <button className="p-2 rounded hover:bg-white/10" onClick={toggle} aria-label="Toggle dark mode">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
        <button className="p-2 rounded hover:bg-white/10" onClick={logout} aria-label="Log out"><LogOut size={18} /></button>
      </header>
      <nav className="hidden md:flex gap-1 px-4 pt-3 max-w-5xl mx-auto">{TABS.map(([to, l, Icon, end]) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => `btn ${isActive ? 'btn-primary' : ''}`}><Icon size={15} />{l}</NavLink>))}</nav>
      <main className="p-4 max-w-5xl mx-auto"><Outlet /></main>
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-surface border-t border-line grid grid-cols-6 z-20">
        {TABS.map(([to, l, Icon, end]) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex flex-col items-center py-2 text-[11px] ${isActive ? 'text-emerald font-medium' : 'text-muted'}`}><Icon size={19} />{l}</NavLink>))}
      </nav>
    </div>
  );
}
