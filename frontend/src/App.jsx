import { Route, Routes } from 'react-router-dom';
import { HomeRedirect, PublicOnly, RequireArea, RequirePerm, StaffHome } from './routes/Guards';
import AdminLayout from './layouts/AdminLayout';
import EmployeeLayout from './layouts/EmployeeLayout';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import Users from './pages/admin/Users';
import { ForgotPassword, ResetPassword } from './pages/auth/Recovery';
import Dashboard from './pages/admin/Dashboard';
import Bins from './pages/admin/Bins';
import BinDetails from './pages/shared/BinDetails';
import Monitoring from './pages/admin/Monitoring';
import { Employees, EmployeeDetails } from './pages/admin/Employees';
import { Vehicles, VehicleDetails } from './pages/admin/Vehicles';
import Predictions from './pages/admin/Predictions';
import RoutesPage from './pages/admin/RoutesPage';
import MapPage from './pages/admin/MapPage';
import Tracking from './pages/admin/Tracking';
import Schedules from './pages/admin/Schedules';
import Collections from './pages/admin/Collections';
import Alerts from './pages/admin/Alerts';
import Reports from './pages/admin/Reports';
import Settings from './pages/admin/Settings';
import Profile from './pages/shared/Profile';
import EmpDashboard from './pages/employee/EmpDashboard';
import { MyRoutes, RouteDetails, Tasks, History, MySchedule } from './pages/employee/EmpPages';

export default function App() {
  return (
    <Routes>
      <Route element={<PublicOnly />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
      </Route>
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/" element={<HomeRedirect />} />

      <Route element={<RequireArea area="staff" />}>
        <Route path="/admin" element={<AdminLayout />}>
          <Route element={<RequirePerm perm="dashboard.view" />}><Route index element={<StaffHome><Dashboard /></StaffHome>} /></Route>
          <Route element={<RequirePerm perm="bins.view" />}>
            <Route path="bins" element={<Bins />} /><Route path="bins/:id" element={<BinDetails base="/admin" />} />
            <Route path="monitoring" element={<Monitoring />} /><Route path="map" element={<MapPage />} /></Route>
          <Route element={<RequirePerm perm="employees.view" />}><Route path="employees" element={<Employees />} /><Route path="employees/:id" element={<EmployeeDetails />} /></Route>
          <Route element={<RequirePerm perm="vehicles.view" />}><Route path="vehicles" element={<Vehicles />} /><Route path="vehicles/:id" element={<VehicleDetails />} /></Route>
          <Route element={<RequirePerm perm="vehicles.view" />}><Route path="tracking" element={<Tracking />} /></Route>
          <Route element={<RequirePerm perm="routes.view" />}><Route path="routes" element={<RoutesPage />} /></Route>
          <Route element={<RequirePerm perm="predictions.view" />}><Route path="predictions" element={<Predictions />} /></Route>
          <Route element={<RequirePerm perm="schedules.view" />}><Route path="schedules" element={<Schedules />} /></Route>
          <Route element={<RequirePerm perm="collections.view" />}><Route path="collections" element={<Collections />} /></Route>
          <Route element={<RequirePerm perm="alerts.view" />}><Route path="alerts" element={<Alerts />} /></Route>
          <Route element={<RequirePerm perm="reports.view" />}><Route path="reports" element={<Reports />} /></Route>
          <Route element={<RequirePerm perm="settings.manage" />}><Route path="settings" element={<Settings />} /></Route>
          <Route element={<RequirePerm perm="users.manage" />}><Route path="users" element={<Users />} /></Route>
          <Route path="profile" element={<Profile />} />
        </Route>
      </Route>

      <Route element={<RequireArea area="employee" />}>
        <Route path="/employee" element={<EmployeeLayout />}>
          <Route index element={<EmpDashboard />} />
          <Route path="routes" element={<MyRoutes />} />
          <Route path="routes/:id" element={<RouteDetails />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="bins/:id" element={<BinDetails base="/employee" />} />
          <Route path="history" element={<History />} />
          <Route path="schedule" element={<MySchedule />} />
          <Route path="profile" element={<Profile />} />
        </Route>
      </Route>
      <Route path="*" element={<div className="p-10"><h1 className="text-2xl font-bold">Page not found</h1><a className="underline" href="/">Go to your dashboard</a></div>} />
    </Routes>
  );
}
