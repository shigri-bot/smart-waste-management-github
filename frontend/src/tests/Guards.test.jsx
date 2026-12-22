import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

let mockUser = null;
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, booting: false, can: (p) => !!mockUser && (mockUser.permissions?.includes('*') || mockUser.permissions?.includes(p)) }) }));
import { RequireArea, RequirePerm } from '../routes/Guards';

const app = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/login" element={<div>login page</div>} />
      <Route element={<RequireArea area="staff" />}>
        <Route path="/admin" element={<div>admin area</div>} />
        <Route element={<RequirePerm perm="users.manage" />}><Route path="/admin/users" element={<div>users page</div>} /></Route>
      </Route>
      <Route path="/employee" element={<div>employee area</div>} />
    </Routes>
  </MemoryRouter>);

describe('route and permission protection', () => {
  it('sends anonymous visitors to login', () => { mockUser = null; app('/admin'); expect(screen.getByText('login page')).toBeInTheDocument(); });
  it('keeps drivers out of the staff area', () => { mockUser = { role: 'employee', permissions: [] }; app('/admin'); expect(screen.getByText('employee area')).toBeInTheDocument(); });
  it('lets admins in everywhere', () => { mockUser = { role: 'admin', permissions: ['*'] }; app('/admin/users'); expect(screen.getByText('users page')).toBeInTheDocument(); });
  it('lets a viewer into staff pages but not user management', () => {
    mockUser = { role: 'viewer', permissions: ['bins.view'] }; app('/admin/users');
    expect(screen.getByRole('alert')).toHaveTextContent('users.manage'); expect(screen.queryByText('users page')).not.toBeInTheDocument();
  });
});
