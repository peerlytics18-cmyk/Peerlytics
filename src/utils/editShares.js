// PEER-55: each student's share of the group's edits for the Analysis chart. The percentages are
// whole numbers that add up to exactly 100 (largest remainder), and nobody with no edits is given
// a slice. With no edits at all there is nothing to share.
export function editShares(members = []) {
  const total = members.reduce((s, m) => s + Math.max(0, Number(m.edits) || 0), 0);
  if (!total) return { total: 0, shares: [] };
  const raw = members
    .map((m, i) => ({ i, name: m.name, edits: Math.max(0, Number(m.edits) || 0) }))
    .filter((m) => m.edits > 0)
    .map((m) => ({ ...m, exact: (m.edits / total) * 100 }));
  raw.forEach((m) => { m.percent = Math.floor(m.exact); });
  let left = 100 - raw.reduce((s, m) => s + m.percent, 0);
  [...raw].sort((a, b) => (b.exact - b.percent) - (a.exact - a.percent) || a.i - b.i).forEach((m) => {
    if (left > 0) { m.percent += 1; left -= 1; }
  });
  return { total, shares: raw.map(({ name, edits, percent }) => ({ name, edits, percent })) };
}
