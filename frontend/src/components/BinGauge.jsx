import { Link } from 'react-router-dom';
import { StatusBadge, SimTag } from './Ui';
import { ago } from '../utils/format';

export const Gauge = ({ level, status }) => (
  <div className={`gauge st-${status}`} role="img" aria-label={`${level ?? 'unknown'} percent full`}><i style={{ height: `${status === 'offline' ? 0 : level || 0}%` }} /></div>
);
/** Live tile for one bin. `base` is '/admin' or '/employee'. */
export default function BinTile({ bin, base = '/admin' }) {
  return (
    <Link to={`${base}/bins/${bin.id}`} className="card p-3 flex gap-3 items-center hover:bg-tint">
      <Gauge level={Number(bin.waste_level)} status={bin.status} />
      <div className="min-w-0 flex-1">
        <div className="font-medium truncate">{bin.name}</div>
        <div className="text-xs text-muted truncate">{bin.bin_code} · {bin.location_text || 'No address'}</div>
        <div className="flex items-center gap-2 mt-1.5 flex-wrap"><StatusBadge status={bin.status} />{bin.sensor_simulated != null || bin.is_simulated != null ? <SimTag simulated={bin.is_simulated ?? bin.sensor_simulated} /> : null}</div>
      </div>
      <div className="text-right"><div className="font-display text-xl font-bold">{bin.waste_level == null ? '—' : `${Number(bin.waste_level).toFixed(0)}%`}</div><div className="text-[11px] text-muted">{ago(bin.last_reading_at)}</div></div>
    </Link>
  );
}
