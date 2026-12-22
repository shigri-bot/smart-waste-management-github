import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { put, saveSession } from '../../services/api';
import { Card, FormError, Input, PageHeader, useForm, Tone } from '../../components/Ui';
import { roleLabel } from '../../utils/nav';

export default function Profile() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const p = useForm({ full_name: user.full_name, phone: user.phone || '' });
  const pw = useForm({ currentPassword: '', newPassword: '' });
  const saveP = p.submit(async (v) => { await put('/auth/profile', v); await refresh(); toast.success('Profile saved'); });
  const savePw = pw.submit(async (v) => { const r = await put('/auth/password', v); saveSession(r); pw.reset(); toast.success('Password changed. Other devices were signed out.'); });
  return (
    <>
      <PageHeader title="My profile" subtitle={`${user.email} · ${roleLabel(user.role)}`} />
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Details"><form onSubmit={saveP}><Input label="Full name" required {...p.bind('full_name')} /><Input label="Phone" hint="Admins receive SMS alerts on this number" {...p.bind('phone')} />
          <FormError error={p.err} /><button className="btn btn-primary" disabled={p.busy}>Save profile</button></form></Card>
        <Card title="Change password"><form onSubmit={savePw}><Input label="Current password" type="password" required {...pw.bind('currentPassword')} />
          <Input label="New password" type="password" minLength={8} required {...pw.bind('newPassword')} /><FormError error={pw.err} /><button className="btn btn-primary" disabled={pw.busy}>Change password</button></form></Card>
        <Card title="What your account can do" className="md:col-span-2">
          {user.permissions.includes('*') ? <p className="text-sm"><Tone tone="bad">Administrator</Tone> Full access to every module, including user management and settings.</p>
            : user.role === 'employee' ? <p className="text-sm">Driver app: your routes, tasks, schedule, history and bin reports.</p>
            : user.permissions.length === 0 ? <p className="text-sm text-muted">No staff permissions are assigned. Ask an administrator.</p>
            : <div className="flex flex-wrap gap-2">{user.permissions.map((p) => <Tone key={p} tone={p.endsWith('.manage') ? 'info' : 'neutral'}>{p}</Tone>)}</div>}
        </Card>
      </div>
    </>
  );
}
