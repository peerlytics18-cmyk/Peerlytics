// Download rows as a CSV file (PEER-36). toCsv already guards against spreadsheet formulas;
// the byte order mark makes Excel read the file as UTF-8.
import { toCsv } from '../utils/billing.js';

const BOM = String.fromCharCode(0xfeff);

export function downloadCsv(name, rows, columns) {
  const url = URL.createObjectURL(new Blob([BOM, toCsv(rows, columns)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
