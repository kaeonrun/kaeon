// Terminal helpers: colours (off when NO_COLOR or not a TTY) and a compact line diff.
const on = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (a, b) => (s) => (on ? `\x1b[${a}m${s}\x1b[${b}m` : String(s));
export const color = { bold: wrap(1, 22), dim: wrap(2, 22), red: wrap(31, 39), green: wrap(32, 39), cyan: wrap(36, 39), violet: wrap(35, 39), yellow: wrap(33, 39) };

/** Line diff with up to 3 lines of context around each change (LCS on lines, fine for source files). */
export function diffLines(a, b) {
  const A = a.split("\n"), B = b.split("\n");
  if (A.length * B.length > 4_000_000) return color.dim(`(large change: ${A.length} → ${B.length} lines)`);
  const n = A.length, m = B.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { ops.push([" ", A[i]]); i++; j++; }
    else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) { ops.push(["+", B[j]]); j++; }
    else { ops.push(["-", A[i]]); i++; }
  }
  const keep = new Set(); ops.forEach((o, k) => { if (o[0] !== " ") for (let d = -3; d <= 3; d++) keep.add(k + d); });
  const out = []; let gap = false;
  ops.forEach((o, k) => { if (!keep.has(k)) { if (!gap) out.push(color.dim("  …")); gap = true; return; } gap = false;
    out.push(o[0] === "+" ? color.green(`+ ${o[1]}`) : o[0] === "-" ? color.red(`- ${o[1]}`) : color.dim(`  ${o[1]}`)); });
  return out.join("\n") || color.dim("(no change)");
}
