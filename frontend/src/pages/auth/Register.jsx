import { useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../../services/api';
import { FormError, Input, useForm } from '../../components/Ui';

export default function Register() {
  const [done, setDone] = useState(null);
  const f = useForm({ full_name: '', email: '', phone: '', password: '', confirm: '', message: '' });
  const go = f.submit(async (v) => {
    if (v.password !== v.confirm) throw new Error('Passwords do not match');
    const r = await post('/auth/register', { full_name: v.full_name, email: v.email, phone: v.phone || null, password: v.password, message: v.message || null });
    setDone(r.message);
  });
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-bold mb-1">Request access</h1>
        <p className="text-sm text-muted mb-5">An administrator reviews every request and decides your role and permissions. You cannot sign in until it is approved.</p>
        {done ? (
          <div className="card p-4 text-sm" role="status"><p>{done}</p><Link className="underline mt-3 inline-block" to="/login">Back to sign in</Link></div>
        ) : (
          <form onSubmit={go}>
            <Input label="Full name" required {...f.bind('full_name')} />
            <Input label="Email" type="email" required autoComplete="username" {...f.bind('email')} />
            <Input label="Phone (optional)" placeholder="+923001234567" {...f.bind('phone')} />
            <Input label="Password" type="password" minLength={8} required autoComplete="new-password" hint="At least 8 characters" {...f.bind('password')} />
            <Input label="Confirm password" type="password" required autoComplete="new-password" {...f.bind('confirm')} />
            <div className="mb-3"><label className="label" htmlFor="reg-message">Why do you need access? (optional)</label><textarea id="reg-message" className="input" rows={2} maxLength={300} {...f.bind('message')} /></div>
            <FormError error={f.err} />
            <button className="btn btn-primary w-full" disabled={f.busy}>{f.busy ? 'Sending…' : 'Send request'}</button>
            <div className="mt-4 text-sm"><Link className="underline" to="/login">Already approved? Sign in</Link></div>
          </form>)}
      </div>
    </div>
  );
}
