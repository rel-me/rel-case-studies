export const GAP_BANDS = [
  ['low', 'Low (below 25%)'],
  ['medium', 'Medium (25% to under 75%)'],
  ['high', 'High (75% or more)'],
  ['missing', 'Comparison unavailable']
];

export function gapBand(gap) {
  if (!Number.isFinite(gap)) return 'missing';
  if (gap < .25) return 'low';
  if (gap < .75) return 'medium';
  return 'high';
}

export function averageGap(gaps) {
  const values = gaps.filter(Number.isFinite);
  return values.length ? values.reduce((sum, gap) => sum + gap, 0) / values.length : null;
}
