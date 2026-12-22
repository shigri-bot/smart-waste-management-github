export const STATUS_LABEL = { low: 'Empty / Low', normal: 'Normal', half: 'Half full', nearly_full: 'Nearly full', full: 'Full', critical: 'Critical', offline: 'Offline' };
export const STATUS_ORDER = ['low', 'normal', 'half', 'nearly_full', 'full', 'critical', 'offline'];
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const ago = (d) => {
  if (!d) return 'never';
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};
export const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(0)}%`);
export const hoursLabel = (h) => (h == null ? 'Not within 12 h' : Number(h) === 0 ? 'Already full' : Number(h) < 1 ? `${Math.round(h * 60)} min` : `${Number(h).toFixed(1)} h`);
export const cap = (s) => (s ? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '');
export const CHART = ['#1f9d6b', '#d67b14', '#cd4b28', '#5e8c7d', '#be9614', '#a01932', '#788086'];
