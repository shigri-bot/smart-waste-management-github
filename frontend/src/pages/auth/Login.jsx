import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { FormError, Input, useForm } from '../../components/Ui';

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const f = useForm({ email: '', password: '' });
  const go = f.submit(async (v) => { const u = await login(v.email, v.password); const home = u.role === 'employee' ? '/employee' : '/admin'; nav(loc.state?.from?.startsWith(home) ? loc.state.from : home, { replace: true }); });
  return (
    <div className="min-h-screen grid lg:grid-cols-[1.1fr_1fr]">
      <div className="hidden lg:flex flex-col justify-between bg-forest text-white p-12">
        <div className="font-display text-xl font-bold">Smart Waste</div>
        <div>
          <h1 className="text-5xl font-bold leading-[1.05] max-w-md">Empty the bins that are full. Skip the ones that are not.</h1>
          <p className="mt-5 text-white/70 max-w-md">Ultrasonic sensors report each bin’s fill level, predictions say when it will overflow, and routes send trucks only where they are needed.</p>
        </div>
        <div className="flex gap-5 items-end" aria-hidden>{[22, 48, 71, 92].map((h, i) => (
          <div key={h} className={`gauge st-${['low', 'normal', 'nearly_full', 'critical'][i]}`} style={{ width: 54, height: 78 }}><i style={{ height: `${h}%` }} /></div>))}</div>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={go} className="w-full max-w-sm">
          <h2 className="text-2xl font-bold mb-1">Sign in</h2>
          <p className="text-sm text-muted mb-6">Administrators, supervisors, viewers and drivers all sign in here.</p>
          <Input label="Email" type="email" autoComplete="username" required {...f.bind('email')} />
          <Input label="Password" type="password" autoComplete="current-password" required {...f.bind('password')} />
          <FormError error={f.err} />
          <button className="btn btn-primary w-full" disabled={f.busy}>{f.busy ? 'Signing in…' : 'Sign in'}</button>
          <div className="mt-4 text-sm flex justify-between"><Link className="underline" to="/forgot-password">Forgot your password?</Link><Link className="underline" to="/register">Request access</Link></div>
          <p className="text-xs text-muted mt-8">New accounts need administrator approval before they can sign in. Administrator accounts can only be created by another administrator.</p>
        </form>
      </div>
    </div>
  );
}
