/**
 * Bilinear interpolation over an NLDM-style lookup table.
 *
 * Table shape: { index1: number[], index2?: number[], values: number[][] }
 * (`index_1` / `index_2` spellings are also accepted.)
 * Rows of `values` correspond to index1, columns to index2.
 *
 * Inputs outside the grid are clamped to the nearest edge (no extrapolation,
 * matching how STA tools treat out-of-range slews/loads for a first estimate).
 * Results at exact grid points are exact.
 *
 * One-dimensional tables are supported: either index2 is absent/empty and
 * `values` is a single row over index1, or `values` is a flat number[].
 */
export function interpolateTable(table, x, y) {
  if (!table || typeof table !== 'object') throw new TypeError('interpolateTable: table must be an object');
  const index1 = table.index1 ?? table.index_1 ?? [];
  const index2 = table.index2 ?? table.index_2 ?? [];
  let values = table.values ?? [];
  if (!Array.isArray(values) || values.length === 0) throw new TypeError('interpolateTable: table.values must be a non-empty array');
  if (typeof x !== 'number' || Number.isNaN(x)) throw new TypeError('interpolateTable: x must be a number');

  // Flat 1D values.
  if (typeof values[0] === 'number') values = [values];

  const hasY = Array.isArray(index2) && index2.length > 0 && values[0].length > 1;
  const hasX = Array.isArray(index1) && index1.length > 0;

  if (!hasX && !hasY) return values[0][0];

  // 1D: single row over index1 (y ignored), or single column over index1.
  if (!hasY) {
    const row = values.length === 1 ? values[0] : values.map((r) => r[0]);
    return interp1D(index1, row, x);
  }
  if (!hasX) {
    return interp1D(index2, values[0], y ?? index2[0]);
  }
  if (typeof y !== 'number' || Number.isNaN(y)) throw new TypeError('interpolateTable: y must be a number for a 2D table');

  const [i0, i1, fx] = bracket(index1, x);
  const [j0, j1, fy] = bracket(index2, y);
  const v00 = values[i0][j0];
  const v01 = values[i0][j1];
  const v10 = values[i1][j0];
  const v11 = values[i1][j1];
  // Short-circuit exact corners/edges so grid points return bit-exact values.
  if (fx === 0 && fy === 0) return v00;
  if (fx === 0 && fy === 1) return v01;
  if (fx === 1 && fy === 0) return v10;
  if (fx === 1 && fy === 1) return v11;
  const top = v00 + (v01 - v00) * fy;
  const bottom = v10 + (v11 - v10) * fy;
  return top + (bottom - top) * fx;
}

function interp1D(index, row, x) {
  if (!index || index.length === 0) return row[0];
  const [i0, i1, f] = bracket(index, x);
  if (f === 0) return row[i0];
  if (f === 1) return row[i1];
  return row[i0] + (row[i1] - row[i0]) * f;
}

/** Returns [loIndex, hiIndex, fraction] with x clamped to the index range. */
function bracket(index, x) {
  const n = index.length;
  if (n === 1) return [0, 0, 0];
  const ascending = index[n - 1] >= index[0];
  const clamped = ascending
    ? Math.min(Math.max(x, index[0]), index[n - 1])
    : Math.min(Math.max(x, index[n - 1]), index[0]);
  for (let i = 0; i < n - 1; i++) {
    const a = index[i];
    const b = index[i + 1];
    if ((ascending && clamped >= a && clamped <= b) || (!ascending && clamped <= a && clamped >= b)) {
      if (b === a) return [i, i + 1, 0];
      return [i, i + 1, (clamped - a) / (b - a)];
    }
  }
  return [n - 2, n - 1, 1];
}
