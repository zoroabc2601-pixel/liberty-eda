# liberty-eda

Zero-dependency JavaScript (ESM, Node >= 18) parser for Liberty (`.lib`)
standard-cell timing/power library files — the Synopsys Liberty format used
by EDA / static timing analysis (STA) tools and open PDKs such as Sky130 and
ASAP7.

Python and C++ Liberty parsers exist (for example Python liberty tools and
OpenSTA), but JavaScript tooling — web-based EDA viewers, Node build scripts,
browser timing explorers — has had no small standalone parser to depend on.
`liberty-eda` fills that gap with no dependencies and hand-written
TypeScript types.

## Install

```sh
npm install liberty-eda
```

## Usage

```js
import { readFileSync } from 'node:fs';
import { parseLibrary, parseLiberty, interpolateTable } from 'liberty-eda';

const text = readFileSync('sky130_fd_sc_hd__tt_025C_1v80.lib', 'utf8');
const lib = parseLibrary(text);

console.log(lib.name);                       // library name
console.log(lib.attributes.time_unit);       // "1ns"
console.log(lib.attributes.capacitive_load_unit); // [1, "pf"]
console.log(lib.operatingConditions[0].attributes.voltage);
console.log(lib.luTableTemplates.map((t) => t.name));

const inv = lib.cells.find((c) => c.name.endsWith('inv_1'));
console.log(inv.area, inv.leakage);
const y = inv.pins.find((p) => p.name === 'Y');
console.log(y.direction, y.function);        // "output", "(!A)"

const arc = y.timing[0];
console.log(arc.relatedPin, arc.timingSense);
// Bilinear NLDM interpolation: input slew x output load.
// Out-of-grid inputs clamp to the nearest edge; grid points are exact.
const delay = interpolateTable(arc.cellRise, 0.05, 0.01);
```

### Raw AST — nothing is lost

`parseLibrary` interprets the common semantic layer (units, operating
conditions, `lu_table_template`s and `power_lut_template`s, `define`s,
`voltage_map`s, `wire_load`s, `normalized_driver_waveform`s, bus `type`s,
cells with `pg_pin` power/ground pins and `test_cell` scan views,
pins/buses/bundles, timing arcs, NLDM tables, internal power, conditional
leakage, and raw `ff` / `latch` / `statetable` groups). Repeated attributes
(real libraries repeat `voltage_map(...)`, `define(...)`, `fanout_length(...)`)
collect into arrays in `attributes` instead of keeping only the last one.
Everything else is preserved verbatim in the raw AST:

```js
const root = parseLiberty(text);
// { type: 'root', children: [
//   { type: 'group',   name: 'library', values: [...], children: [...] },
//   // simple:  { type: 'simple',  name, value, line, column }
//   // complex: { type: 'complex', name, values, line, column }
// ], diagnostics: [] }

lib.raw;       // the library group node
lib.document;  // the whole raw document
inv.raw;       // the cell group node, unknown groups included
```

### Syntax covered

- Groups `name (values) { ... }`, simple attributes `name : value ;`,
  complex attributes `name (v1, v2) ;`
- Quoted strings with escapes, numbers (scientific notation, negatives,
  leading-dot), and bare identifiers; unquoted units like `1ns` stay intact
- `/* ... */` and `//` comments, backslash-newline line continuations
- The common quoted comma-list idiom: `index_1 ("0.01, 0.05, 0.10");`
- Table indexes inherited from their `lu_table_template` when a table omits
  them, and flat single-`values(...)` 2D tables reshaped into rows
- `bus` pins with nested member pins, and `bundle` pins with `members`

### Errors and tolerant mode

By default malformed input throws `LibertySyntaxError` with `line` and
`column`. With `{ tolerant: true }`, malformed statements are skipped
(recovery synchronizes to the next `;` or `}`) and problems are collected
in `diagnostics` instead — useful for best-effort browsing of a damaged or
vendor-flavoured file:

```js
const lib = parseLibrary(text, { tolerant: true });
for (const d of lib.diagnostics) console.warn(d.line, d.column, d.message);
```

## Honest limits

- **No CCS/CCSN waveform semantics.** CCS timing/power groups
  (`ccsn_first_stage`, `output_current_rise`, receiver capacitance, noise
  groups, and similar) parse into the raw AST like any other group, but are
  not interpreted into a semantic model.
- **No compiled `.db` support.** Only textual `.lib` input.
- **Validated on one real library, not every vendor flavour.** See below.
  CCS-heavy, bus/bundle-heavy, and other-corner files are not yet covered by
  a real-file run (bus/`type` handling is fixture-tested only); unusual
  vendor extensions should still parse via the raw AST / tolerant mode, but
  please file an issue with a failing snippet if one does not.
- Interpolation is plain bilinear with edge clamping — an estimate helper,
  not a sign-off STA engine. It does not model slew propagation, derating,
  or `k`-factor scaling.

## Real-file validation

Validated 2026-12-17 against the real Sky130 high-density library
`sky130_fd_sc_hd__tt_025C_1v80.lib` (12,800,135 bytes, 173,160 lines;
sha256 `ec0e1067a35c8bf20b11e58d1e8ac53326067e4dac84a125cc1b917a3518d0d9`)
as mirrored in OpenROAD-flow-scripts
(`flow/platforms/sky130hd/lib/`; the SkyWater Sky130 PDK is Apache-2.0).
Strict parse: **428 cells, 1,771 signal pins, 1,729 `pg_pin`s, 24
`test_cell`s (153 scan pins), 1,842 timing arcs, 2,477 internal-power
groups, 6,244 conditional-leakage groups, 11,100 NLDM/power tables,
0 diagnostics**, in roughly 1.7–2.8 s on the test machine. The full file is
not vendored here; `test/fixtures/sky130-real-excerpt.lib` is a reduced
excerpt preserving the constructs that exposed semantic gaps (`pg_pin`,
`test_cell`, `power_lut_template`, repeated `define`/`voltage_map`,
`wire_load`, `normalized_driver_waveform`), with source and license noted in
its header.

## API

- `parseLibrary(text, options?)` — semantic library model (see above)
- `parseLiberty(text, options?)` — raw AST for the whole document
- `interpolateTable(table, x, y?)` — bilinear interpolation, clamped, exact
  at grid points; also accepts 1D tables
- `tokenize(text, options?)` — the lexer, for tooling
- `childGroups` / `firstGroup` / `simpleValue` / `complexValues` /
  `attributesOf` / `flattenNumbers` — AST helpers
- `LibertySyntaxError` — error type with `line` / `column`

## License

MIT © Zoro
