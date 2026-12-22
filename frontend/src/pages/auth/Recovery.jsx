import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { post } from '../../services/api';
import { FormError, Input, useForm } from '../../components/Ui';

const Shell = ({ title, children }) => (
  <div className="min-h-screen flex items-center justify-center p-6"><div className="w-full max-w-sm"><h1 className="text-2xl font-bold mb-4">{title}</h1>{children}
    <div className="mt-4 text-sm"><Link className="underline" to="/login">Back to sign in</Link></div></div></div>
);
export function ForgotPassword() {
  const [done, setDone] = useState(null);
  const f = useForm({ email: '' });
  const go = f.submit(async (v) => setDone(await post('/auth/forgot-password', v)));
  return (
    <Shell title="Reset your password">
      {done ? (
        <div className="card p-4 text-sm"><p>{done.message}</p>
          {done.dev_reset_link && <p className="mt-3 break-all"><strong>Development only (no email configured):</strong> <a className="underline" href={done.dev_reset_link}>open reset link</a></p>}</div>
      ) : (
        <form onSubmit={go}><Input label="Account email" type="email" required {...f.bind('email')} /><FormError error={f.err} />
          <button className="btn btn-primary w-full" disabled={f.busy}>{f.busy ? 'Sending…' : 'Send reset link'}</button></form>)}
    </Shell>
  );
}
export function ResetPassword() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [msg, setMsg] = useState('');
  const f = useForm({ password: '', confirm: '' });
  const go = f.submit(async (v) => {
    if (v.password !== v.confirm) throw Object.assign(new Error('Passwords do not match'), {});
    const r = await post('/auth/reset-password', { token: params.get('token') || '', password: v.password });
    setMsg(r.message); setTimeout(() => nav('/login'), 1800);
  });
  return (
    <Shell title="Choose a new password">
      {msg ? <p className="card p-4 text-sm">{msg}</p> : (
        <form onSubmit={go}><Input label="New password" type="password" minLength={8} required hint="At least 8 characters" {...f.bind('password')} />
          <Input label="Confirm password" type="password" required {...f.bind('confirm')} /><FormError error={f.err} />
          <button className="btn btn-primary w-full" disabled={f.busy}>Update password</button></form>)}
    </Shell>
  );
}
