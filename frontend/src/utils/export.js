import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const cell = (v) => (v == null ? '' : String(v));
export function downloadCSV(filename, columns, rows) {
  const esc = (v) => `"${cell(v).replace(/"/g, '""')}"`;
  const csv = [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(r[c.key])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
export function downloadPDF(filename, title, subtitle, columns, rows) {
  const doc = new jsPDF({ orientation: columns.length > 5 ? 'landscape' : 'portrait' });
  doc.setFontSize(16); doc.text(title, 14, 16);
  doc.setFontSize(9); doc.setTextColor(110); doc.text(subtitle, 14, 22);
  autoTable(doc, { startY: 28, head: [columns.map((c) => c.label)], body: rows.map((r) => columns.map((c) => cell(r[c.key]))),
    headStyles: { fillColor: [20, 52, 43] }, styles: { fontSize: 8 } });
  doc.save(filename);
}
