/** Classify a Chart.js segment, including callbacks where either endpoint is null. */
export function classifyPremiumLink<T extends {segment: number}>(
  rows: Array<T | null>, key: keyof T, start: number, end: number,
): {gap: boolean; basketChange: boolean} {
  let left = start, right = end;
  const valid = (i: number) => typeof rows[i]?.[key] === 'number' && Number.isFinite(rows[i]?.[key] as number);
  while (left >= 0 && !valid(left)) left--;
  while (right < rows.length && !valid(right)) right++;
  const before = rows[left], after = rows[right];
  return {gap: right - left > 1, basketChange: !!before && !!after && before.segment !== after.segment};
}
