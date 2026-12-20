# Changelog

## 0.2.0

- Validated against the real Sky130 `sky130_fd_sc_hd__tt_025C_1v80.lib`
  (12.8 MB, 428 cells, strict parse, 0 diagnostics; see README). The full
  file is not vendored; a reduced excerpt fixture with source/license noted
  covers the constructs it exposed.
- Semantic layer now exposes what that file showed was invisible:
  cell `pgPins` (1,729 in the real file) and `testCells` (24, with scan pins
  and their `ff`), cell `footprint`, pin `relatedPowerPin` /
  `relatedGroundPin` / `maxTransition` / `powerDownFunction` / `threeState` /
  `signalType`, and library `powerLutTemplates` (now also used for
  internal-power template index inheritance), `defines`, `voltageMaps`,
  `wireLoads`, `normalizedDriverWaveforms`, and bus `types`.
- `attributesOf` no longer silently drops repeated attributes
  (`voltage_map`, `define`, `fanout_length`, table `values` rows): repeats
  collect into an array of occurrences. Single occurrences are unchanged.

## 0.1.0

- Initial release.
- Full Liberty syntax lexer/parser: groups, simple and complex attributes,
  quoted strings with escapes, scientific/negative numbers, identifiers,
  `/* */` and `//` comments, and backslash-newline continuations.
- Diagnostics with line/column, plus a tolerant mode that recovers from
  malformed statements and collects diagnostics.
- Semantic layer via `parseLibrary`: units and nominal conditions, operating
  conditions, `lu_table_template`s, cells (area, leakage, conditional
  leakage), pins/buses/bundles, timing arcs with NLDM tables, internal
  power, and raw `ff`/`latch`/`statetable` groups. The raw AST is retained
  so unknown groups are never lost.
- `interpolateTable` bilinear interpolation with edge clamping, exact at
  grid points, including 1D constraint tables.
- Hand-written TypeScript types, zero dependencies, Node >= 18.
