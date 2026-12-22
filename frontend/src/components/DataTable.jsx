import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Empty } from './Ui';

/** columns: [{key,label,render?,sortable?,sortValue?}] — client-side sort + pagination. */
export default function DataTable({ columns, rows, pageSize = 10, onRowClick, empty }) {
  const [sort, setSort] = useState(null);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    const val = (r) => (col?.sortValue ? col.sortValue(r) : r[sort.key]);
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null) return 1; if (y == null) return -1;
      const c = typeof x === 'number' || !isNaN(Number(x)) && !isNaN(Number(y)) ? Number(x) - Number(y) : String(x).localeCompare(String(y));
      return sort.dir === 'asc' ? c : -c;
    });
  }, [rows, sort, columns]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const view = sorted.slice(cur * pageSize, cur * pageSize + pageSize);
  if (!rows.length) return empty || <Empty title="Nothing here yet" />;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr>{columns.map((c) => (
            <th key={c.key} className="th" aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              {c.sortable === false ? c.label : (
                <button className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: 'asc' }))}>
                  {c.label}{sort?.key === c.key && (sort.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
                </button>)}
            </th>))}</tr></thead>
          <tbody>{view.map((r, i) => (
            <tr key={r.id ?? i} className={onRowClick ? 'cursor-pointer hover:bg-tint' : ''} onClick={() => onRowClick?.(r)}>
              {columns.map((c) => <td key={c.key} className="td">{c.render ? c.render(r) : (r[c.key] ?? '—')}</td>)}
            </tr>))}</tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between pt-3 text-sm text-muted no-print">
          <span>{sorted.length} rows</span>
          <div className="flex items-center gap-2">
            <button className="btn btn-sm" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</button>
            <span>Page {cur + 1} of {pages}</span>
            <button className="btn btn-sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button>
          </div>
        </div>)}
    </div>
  );
}
