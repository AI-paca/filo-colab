/** search.decision computes these gaps before selecting a plateau candidate. */
export function chord(rows: { size: number; acc: number }[]) {
  const [first, ...others] = [...rows].sort((a, b) => a.size - b.size);
  const last = others.at(-1)!;
  const points = rows.map((row) => {
    const fraction = (row.size - first.size) / (last.size - first.size);
    const reference = first.acc + fraction * (last.acc - first.acc);
    return { ...row, reference, gap: row.acc - reference };
  });
  const knee = points.reduce((a, b) => (b.gap > a.gap || (b.gap === a.gap && b.size < a.size) ? b : a));
  return { points, knee };
}
