/**
 * Unified-diff formatter (LCS-based) for previewing patched files.
 */

export function unifiedDiff(before: string, after: string, path: string): string {
  const a = before.split('\n');
  const b = after.split('\n');
  // LCS table (files are UI sources; quadratic is fine at this size).
  const cols = b.length + 1;
  const table = new Uint32Array((a.length + 1) * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * cols + j] = a[i] === b[j]
        ? table[(i + 1) * cols + j + 1] + 1
        : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }
  const ops: [string, string][] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { ops.push([' ', a[i]]); i++; j++; }
    else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) { ops.push(['-', a[i]]); i++; }
    else { ops.push(['+', b[j]]); j++; }
  }
  while (i < a.length) ops.push(['-', a[i++]]);
  while (j < b.length) ops.push(['+', b[j++]]);

  const CONTEXT = 3;
  // Precompute the a/b line number (1-based) at each op index.
  const aAt = new Array<number>(ops.length + 1);
  const bAt = new Array<number>(ops.length + 1);
  aAt[0] = 1; bAt[0] = 1;
  ops.forEach(([tag], index) => {
    aAt[index + 1] = aAt[index] + (tag === '+' ? 0 : 1);
    bAt[index + 1] = bAt[index] + (tag === '-' ? 0 : 1);
  });
  // Group changed op indices into hunks, merging when within 2*CONTEXT.
  const changed = ops.map(([tag], index) => (tag === ' ' ? -1 : index)).filter((index) => index !== -1);
  if (!changed.length) return '';
  const hunks: { start: number; end: number }[] = [];
  for (const index of changed) {
    const last = hunks[hunks.length - 1];
    if (last && index - last.end <= CONTEXT * 2) last.end = index;
    else hunks.push({ start: index, end: index });
  }
  const lines = [`--- a/${path}`, `+++ b/${path}`];
  for (const hunk of hunks) {
    const from = Math.max(0, hunk.start - CONTEXT);
    const to = Math.min(ops.length - 1, hunk.end + CONTEXT);
    let aCount = 0, bCount = 0;
    const body: string[] = [];
    for (let index = from; index <= to; index++) {
      const [tag, text] = ops[index];
      body.push(`${tag}${text}`);
      if (tag !== '+') aCount++;
      if (tag !== '-') bCount++;
    }
    lines.push(`@@ -${aAt[from]},${aCount} +${bAt[from]},${bCount} @@`, ...body);
  }
  return lines.join('\n');
}
