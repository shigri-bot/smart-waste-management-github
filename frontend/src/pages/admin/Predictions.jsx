import { useState } from 'react';
import { Brain, RefreshCw } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import useFetch from '../../hooks/useFetch';
import { get, post } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import { Async, Card, Empty, PageHeader, Tone } from '../../components/Ui';
import { ago, hoursLabel } from '../../utils/format';

export default function Predictions() {
  const { can } = useAuth(); const manage = can('predictions.manage');
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [incSim, setIncSim] = useState(false);
  const [sel, setSel] = useState(null);
  const model = useFetch(() => get('/predictions/model/status'));
  const q = useFetch(() => get('/predictions'));

  const run = async (kind) => {
    setBusy(kind);
    try {
      if (kind === 'refresh') { const r = await post('/predictions/refresh'); toast.success(`Predictions updated for ${r.count} bins`); }
      else { const r = await post('/predictions/train', { include_simulated: incSim }); r.trained ? toast.success(`Model trained: MAE ${r.mae}, RMSE ${r.rmse}`) : toast.info(r.reason); }
      model.reload(); q.reload();
    } catch (e) { toast.error(e.friendly); } finally { setBusy(''); }
  };
  const cols = [
    { key: 'bin_code', label: 'Bin', render: (p) => <div><div className="font-medium">{p.name}</div><div className="text-xs text-muted">{p.bin_code}</div></div> },
    { key: 'current_level', label: 'Measured now', render: (p) => `${Number(p.current_level).toFixed(0)}%` },
    ...[1, 2, 3].map((h) => ({ key: `h${h}`, label: `+${h} h (est.)`, sortable: false, render: (p) => { const x = p.horizons.find((z) => z.hours === h); return x ? `${Number(x.level).toFixed(0)}%` : '—'; } })),
    { key: 'hours_until_full', label: 'Time until full (est.)', render: (p) => hoursLabel(p.hours_until_full), sortValue: (p) => (p.hours_until_full == null ? 999 : Number(p.hours_until_full)) },
    { key: 'method', label: 'Method', render: (p) => <Tone tone={p.method === 'ml_model' ? 'ok' : 'warn'}>{p.method === 'ml_model' ? 'Trained model' : 'Baseline'}</Tone> },
    { key: 'confidence', label: 'Confidence' }, { key: 'created_at', label: 'Updated', render: (p) => ago(p.created_at) },
  ];
  return (
    <>
      <PageHeader title="AI predictions" subtitle="Estimates of when each bin will fill. Always shown as estimates, never as sensor readings"
        actions={manage && <button className="btn btn-primary" disabled={!!busy} onClick={() => run('refresh')}><RefreshCw size={15} className={busy === 'refresh' ? 'animate-spin' : ''} />Run predictions</button>} />
      <div className="grid gap-4 lg:grid-cols-3 mb-4">
        <Card title="Model status" className="lg:col-span-2">
          <Async q={model} skeleton={<div className="skeleton h-20" />}>{(m) => !m.available ? (
            <p className="text-sm"><Tone tone="bad">AI service unavailable</Tone> <span className="text-muted ml-2">{m.error}. Start it with <code>python run.py</code> in ai-service/.</span></p>
          ) : !m.trained ? (
            <p className="text-sm"><Tone tone="warn">No trained model</Tone> <span className="ml-2 text-muted">Predictions use the labelled baseline (linear filling rate) until enough real readings exist to train.</span></p>
          ) : (
            <div className="text-sm grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div><div className="text-muted">Version</div>{m.version}</div><div><div className="text-muted">MAE (held-out)</div>{m.mae} pts</div>
              <div><div className="text-muted">RMSE</div>{m.rmse} pts</div><div><div className="text-muted">vs. “no change” MAE</div>{m.naive_mae} pts {m.beats_naive ? '✓' : '✗'}</div>
              <div><div className="text-muted">Examples</div>{m.samples}</div><div><div className="text-muted">Trained</div>{ago(m.trained_at)}</div>
              <div className="col-span-2">{m.trained_on_simulated ? <Tone tone="warn">Trained on simulated data</Tone> : <Tone tone="ok">Trained on hardware data only</Tone>}</div>
            </div>)}</Async>
        </Card>
        {manage && <Card title="Train model">
          <p className="text-sm text-muted mb-3">Uses stored sensor history. Training is refused when there are too few examples.</p>
          <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={incSim} onChange={(e) => setIncSim(e.target.checked)} />Include simulated readings (demo only)</label>
          <button className="btn w-full" disabled={!!busy} onClick={() => run('train')}><Brain size={15} />{busy === 'train' ? 'Training…' : 'Train / retrain'}</button>
        </Card>}
      </div>
      <Card title="Latest prediction per bin">
        <Async q={q}>{(rows) => rows.length === 0 ? <Empty title="No predictions stored yet" hint="Select “Run predictions”. The AI service must be running." /> : (<>
          <DataTable columns={cols} rows={rows.map((r) => ({ ...r, id: r.bin_id }))} onRowClick={setSel} />
          {sel && (
            <div className="mt-5 border-t border-line pt-4"><h3 className="font-semibold mb-1">{sel.name}: forecast</h3><p className="text-xs text-muted mb-2">{sel.note}</p>
              <div style={{ height: 220 }}><ResponsiveContainer><LineChart data={[{ hours: 0, level: Number(sel.current_level) }, ...sel.horizons]}><CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
                <XAxis dataKey="hours" unit=" h" stroke="rgb(var(--muted))" fontSize={11} /><YAxis domain={[0, 100]} unit="%" stroke="rgb(var(--muted))" fontSize={11} /><Tooltip />
                <ReferenceLine y={90} stroke="rgb(var(--st-full))" strokeDasharray="4 4" /><Line dataKey="level" stroke="rgb(var(--st-nearly_full))" strokeDasharray="6 4" strokeWidth={2} /></LineChart></ResponsiveContainer></div>
              {sel.error_margin != null && <p className="text-xs text-muted">Typical error on held-out data: ±{sel.error_margin} points.</p>}</div>)}
        </>)}</Async>
      </Card>
    </>
  );
}
