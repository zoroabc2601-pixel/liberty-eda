import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseLiberty, parseLibrary, interpolateTable, tokenize,
  flattenNumbers, LibertySyntaxError, firstGroup, childGroups,
} from '../src/index.js';

const fixture = readFileSync(new URL('./fixtures/sample.lib', import.meta.url), 'utf8');
const lib = parseLibrary(fixture);
const cell = (suffix) => lib.cells.find((c) => c.name.endsWith(suffix));
const pin = (c, name) => c.pins.find((p) => p.name === name);

test('parses library name and unit attributes', () => {
  assert.equal(lib.name, 'sky130_fd_sc_hd__tt_025C_1v80');
  assert.equal(lib.attributes.time_unit, '1ns');
  assert.equal(lib.attributes.voltage_unit, '1V');
  assert.equal(lib.attributes.leakage_power_unit, '1nW');
  assert.deepEqual(lib.attributes.capacitive_load_unit, [1, 'pf']);
  assert.equal(lib.attributes.delay_model, 'table_lookup');
});

test('parses nominal conditions and operating conditions', () => {
  assert.equal(lib.attributes.nom_voltage, 1.8);
  assert.equal(lib.attributes.nom_temperature, 25);
  assert.equal(lib.operatingConditions.length, 1);
  assert.equal(lib.operatingConditions[0].name, 'tt_025C_1v80');
  assert.equal(lib.operatingConditions[0].attributes.voltage, 1.8);
  assert.equal(lib.operatingConditions[0].attributes.tree_type, 'balanced_tree');
});

test('parses lu_table_templates with variables and indexes', () => {
  assert.equal(lib.luTableTemplates.length, 3);
  const t = lib.luTableTemplates[0];
  assert.equal(t.name, 'delay_template_3x3');
  assert.equal(t.variable_1, 'input_net_transition');
  assert.equal(t.variable_2, 'total_output_net_capacitance');
  assert.deepEqual(t.index_1, [0.01, 0.05, 0.1]);
  assert.deepEqual(t.index_2, [0.001, 0.01, 0.05]);
});

test('parses all cells with area and leakage', () => {
  assert.deepEqual(lib.cells.map((c) => c.name), [
    'sky130_fd_sc_hd__inv_1', 'sky130_fd_sc_hd__nand2_1', 'sky130_fd_sc_hd__dfxtp_1',
  ]);
  assert.equal(cell('inv_1').area, 1.8424);
  assert.equal(cell('inv_1').leakage, 12.5);
  assert.equal(cell('dfxtp_1').leakage, 42);
});

test('parses pin direction, capacitance and function', () => {
  const inv = cell('inv_1');
  assert.equal(pin(inv, 'A').direction, 'input');
  assert.equal(pin(inv, 'A').capacitance, 0.00186);
  assert.equal(pin(inv, 'Y').direction, 'output');
  assert.equal(pin(inv, 'Y').function, '(!A)');
  assert.equal(pin(inv, 'Y').maxCapacitance, 0.5);
});

test('parses NLDM timing tables as 2D values', () => {
  const timing = pin(cell('inv_1'), 'Y').timing[0];
  assert.equal(timing.relatedPin, 'A');
  assert.equal(timing.timingSense, 'negative_unate');
  assert.equal(timing.cellRise.template, 'delay_template_3x3');
  assert.deepEqual(timing.cellRise.index1, [0.01, 0.05, 0.1]);
  assert.deepEqual(timing.cellRise.index2, [0.001, 0.01, 0.05]);
  assert.deepEqual(timing.cellRise.values[1], [0.025, 0.04, 0.075]);
  assert.equal(timing.cellRise.values.length, 3);
});

test('table indexes are inherited from the template when omitted', () => {
  const timing = pin(cell('inv_1'), 'Y').timing[0];
  assert.deepEqual(timing.cellFall.index1, [0.01, 0.05, 0.1]);
  assert.deepEqual(timing.cellFall.index2, [0.001, 0.01, 0.05]);
});

test('flat values(...) for a 2D table is reshaped into rows', () => {
  const timing = pin(cell('inv_1'), 'Y').timing[0];
  assert.deepEqual(timing.riseTransition.values, [
    [0.012, 0.02, 0.045], [0.03, 0.04, 0.065], [0.06, 0.075, 0.105],
  ]);
});

test('parses internal_power tables', () => {
  const power = pin(cell('inv_1'), 'Y').internalPower[0];
  assert.equal(power.relatedPin, 'A');
  assert.equal(power.risePower.template, 'power_template_3x3');
  assert.deepEqual(power.risePower.values[0], [0.1, 0.2, 0.4]);
  assert.deepEqual(power.fallPower.values[2], [0.14, 0.27, 0.5]);
});

test('parses multiple timing arcs with when conditions', () => {
  const y = pin(cell('nand2_1'), 'Y');
  assert.equal(y.timing.length, 2);
  assert.equal(y.timing[1].relatedPin, 'B');
  assert.equal(y.timing[1].when, 'A');
  assert.equal(y.function, '(!(A&B))');
});

test('parses conditional leakage_power groups', () => {
  const nand = cell('nand2_1');
  assert.equal(nand.leakagePower.length, 1);
  assert.equal(nand.leakagePower[0].when, 'A & B');
  assert.equal(nand.leakagePower[0].value, 20);
});

test('parses bus pins with nested member pins', () => {
  const bus = pin(cell('nand2_1'), 'DATA');
  assert.equal(bus.kind, 'bus');
  assert.equal(bus.busType, 'DATA_bus');
  assert.deepEqual(bus.nestedPins.map((p) => p.name), ['DATA[0]', 'DATA[1]']);
  assert.equal(bus.nestedPins[1].capacitance, 0.0021);
});

test('preserves ff group and clock pin on a DFF', () => {
  const dff = cell('dfxtp_1');
  assert.equal(dff.ff.type, 'group');
  assert.deepEqual(dff.ff.values, ['IQ', 'IQN']);
  assert.equal(dff.sequential[0].kind, 'ff');
  assert.equal(dff.sequential[0].attributes.clocked_on, 'CLK');
  assert.equal(pin(dff, 'CLK').clock, true);
});

test('parses setup constraint tables (1D)', () => {
  const timing = pin(cell('dfxtp_1'), 'D').timing[0];
  assert.equal(timing.timingType, 'setup_rising');
  assert.deepEqual(timing.riseConstraint.index1, [0.01, 0.05, 0.1]);
  assert.deepEqual(timing.riseConstraint.values, [[0.05, 0.06, 0.08]]);
  assert.equal(interpolateTable(timing.riseConstraint, 0.05), 0.06);
});

test('unknown groups are preserved in the raw AST', () => {
  const dff = cell('dfxtp_1');
  const vendor = firstGroup(dff.raw, 'vendor_extension_group');
  assert.ok(vendor);
  assert.equal(vendor.children[0].value, -125);
  assert.equal(firstGroup(vendor, 'nested').children[0].value, 'true');
  assert.equal(lib.document.type, 'root');
  assert.equal(lib.raw.name, 'library');
});

test('raw AST distinguishes simple, complex and group statements', () => {
  const root = parseLiberty('library (x) { time_unit : "1ns"; cap (1, pf); cell (INV) { area : 1; } }');
  const library = root.children[0];
  assert.equal(library.type, 'group');
  assert.deepEqual(library.values, ['x']);
  assert.deepEqual(library.children.map((c) => c.type), ['simple', 'complex', 'group']);
  assert.deepEqual(library.children[1].values, [1, 'pf']);
  assert.deepEqual(root.diagnostics, []);
});

test('quoted strings support escapes', () => {
  assert.equal(lib.attributes.comment_note, 'escaped "quote" and \\ backslash');
  const root = parseLiberty('library (x) { note : "a\\nb\\tc"; }');
  assert.equal(root.children[0].children[0].value, 'a\nb\tc');
});

test('block comments, line comments and continuations are handled', () => {
  const text = '/* head */ library (x) { // trailing\n  a : 1; /* mid */ b (1, \\\n 2); }';
  const root = parseLiberty(text);
  assert.deepEqual(root.children[0].children[1].values, [1, 2]);
  // Fixture values rows use continuations and still parse (checked above too).
  assert.equal(pin(cell('inv_1'), 'Y').timing[0].cellRise.values[2][2], 0.1);
});

test('scientific, negative and leading-dot numbers parse', () => {
  const root = parseLiberty('library (x) { a : -1.25e+2; b : 1.6e-3; c : .5; d : +3.; }');
  assert.deepEqual(root.children[0].children.map((c) => c.value), [-125, 0.0016, 0.5, 3]);
  assert.equal(pin(cell('nand2_1'), 'A').capacitance, 0.0016);
});

test('unquoted unit glued to a number stays one string value', () => {
  const parsed = parseLibrary('library (x) { time_unit : 1ns; }');
  assert.equal(parsed.attributes.time_unit, '1ns');
});

test('flattenNumbers splits quoted comma lists', () => {
  assert.deepEqual(flattenNumbers(['0.01, 0.05', 0.1, '']), [0.01, 0.05, 0.1]);
});

test('interpolation is exact at grid points', () => {
  const table = pin(cell('inv_1'), 'Y').timing[0].cellRise;
  assert.equal(interpolateTable(table, 0.01, 0.001), 0.02);
  assert.equal(interpolateTable(table, 0.05, 0.01), 0.04);
  assert.equal(interpolateTable(table, 0.1, 0.05), 0.1);
});

test('interpolation is bilinear at midpoints', () => {
  const table = { index1: [0, 1], index2: [0, 2], values: [[0, 2], [4, 10]] };
  assert.equal(interpolateTable(table, 0.5, 1), 4); // mean of corners weighted
  assert.equal(interpolateTable(table, 0, 1), 1);
  assert.equal(interpolateTable(table, 0.5, 0), 2);
});

test('interpolation clamps outside the grid instead of extrapolating', () => {
  const table = { index1: [0.01, 0.1], index2: [0.001, 0.05], values: [[1, 2], [3, 4]] };
  assert.equal(interpolateTable(table, -5, -5), 1);
  assert.equal(interpolateTable(table, 99, 99), 4);
  assert.equal(interpolateTable(table, 99, 0.001), 3);
});

test('interpolation supports flat 1D values and index_1 spelling', () => {
  assert.equal(interpolateTable({ index_1: [0, 10], values: [0, 100] }, 2.5), 25);
  assert.equal(interpolateTable({ index1: [0, 10], values: [[5, 15]] }, 10), 15);
});

test('interpolation rejects invalid input', () => {
  assert.throws(() => interpolateTable(null, 1, 2), TypeError);
  assert.throws(() => interpolateTable({ index1: [0, 1], index2: [0, 1], values: [[1, 2], [3, 4]] }, 0.5), TypeError);
  assert.throws(() => interpolateTable({ values: [] }, 1), TypeError);
});

test('malformed input throws with line and column', () => {
  assert.throws(
    () => parseLiberty('library (x) {\n  area 1.0;\n}'),
    (err) => err instanceof LibertySyntaxError && err.line === 2 && typeof err.column === 'number',
  );
  assert.throws(() => parseLiberty('library (x) { a : "unterminated; }'), LibertySyntaxError);
  assert.throws(() => parseLiberty('/* never closed'), LibertySyntaxError);
  assert.throws(() => parseLiberty('library (x) { a : 1;'), LibertySyntaxError);
});

test('tolerant mode recovers and collects diagnostics', () => {
  const text = 'library (x) { good : 1; broken statement here; also_good : 2; cell (INV) { area : 1; } }';
  const parsed = parseLibrary(text, { tolerant: true });
  assert.equal(parsed.attributes.good, 1);
  assert.equal(parsed.attributes.also_good, 2);
  assert.equal(parsed.cells.length, 1);
  assert.ok(parsed.diagnostics.length >= 1);
  assert.equal(typeof parsed.diagnostics[0].line, 'number');
});

test('missing semicolon is an error strict, a diagnostic tolerant', () => {
  assert.throws(() => parseLiberty('library (x) { a : 1 b : 2; }'), LibertySyntaxError);
  const root = parseLiberty('library (x) { a : 1 b : 2; }', { tolerant: true });
  assert.equal(root.children[0].children.length, 2);
  assert.ok(root.diagnostics.some((d) => d.message.includes("Missing ';'")));
});

test('parseLibrary without a library group throws (or diagnoses tolerant)', () => {
  assert.throws(() => parseLibrary('cell (INV) { }'), /No top-level library group/);
  const parsed = parseLibrary('cell (INV) { }', { tolerant: true });
  assert.equal(parsed.name, null);
  assert.deepEqual(parsed.cells, []);
  assert.ok(parsed.diagnostics.length >= 1);
});

test('tokenize reports types and positions', () => {
  const tokens = tokenize('cell (INV) {\n area : 1.5;\n}');
  assert.deepEqual(tokens.slice(0, 4).map((t) => t.value), ['cell', '(', 'INV', ')']);
  const area = tokens.find((t) => t.value === 'area');
  assert.equal(area.line, 2);
  assert.equal(tokens.at(-1).type, 'eof');
});

test('latch and statetable groups are preserved', () => {
  const parsed = parseLibrary(`library (x) { cell (LATCH) {
    latch (IQ, IQN) { enable : "EN"; data_in : "D"; }
    statetable ("CLK D", "IQ") { table : "L L : L, H H : H"; }
  } }`);
  const c = parsed.cells[0];
  assert.ok(c.latch);
  assert.ok(c.statetable);
  assert.deepEqual(c.sequential.map((s) => s.kind), ['latch', 'statetable']);
});

test('bundle pins expose members', () => {
  const parsed = parseLibrary('library (x) { cell (C) { bundle (AB) { members (A, B); direction : input; } } }');
  const bundle = parsed.cells[0].pins[0];
  assert.equal(bundle.kind, 'bundle');
  assert.deepEqual(bundle.members, ['A', 'B']);
});

test('empty value lists and trailing commas parse', () => {
  const root = parseLiberty('library (x) { timing () { } vals (1, 2,); }');
  const library = root.children[0];
  assert.deepEqual(childGroups(library, 'timing')[0].values, []);
  assert.deepEqual(library.children[1].values, [1, 2]);
});

test('non-string input is rejected', () => {
  assert.throws(() => parseLiberty(42), TypeError);
  assert.throws(() => parseLibrary(null), TypeError);
});

// --- Real-file validation -------------------------------------------------
// Reduced excerpt of the real Sky130 hd library (see fixture header for the
// source URL and Apache-2.0 license note). The full 12.8 MB / 428-cell file
// parses strict with zero diagnostics; these tests pin the semantic gaps
// that file exposed (pg_pin, test_cell, power templates, repeated attrs).
const realText = readFileSync(new URL('./fixtures/sky130-real-excerpt.lib', import.meta.url), 'utf8');
const real = parseLibrary(realText);
const realCell = (name) => real.cells.find((c) => c.name === name);

test('real excerpt: defines and voltage maps are all kept, not last-wins', () => {
  assert.deepEqual(real.defines.map((d) => [d.name, d.group, d.type]), [
    ['def_sim_opt', 'library', 'string'],
    ['sim_opt', 'timing', 'string'],
  ]);
  assert.deepEqual(real.voltageMaps.map((v) => [v.name, v.voltage]), [
    ['VGND', 0], ['VPB', 1.8], ['VPWR', 1.8],
  ]);
  // Repeated complex attributes collect in attributesOf instead of collapsing.
  assert.equal(real.attributes.voltage_map.length, 3);
  assert.deepEqual(real.attributes.voltage_map[0], ['VGND', 0]);
  assert.equal(real.attributes.define.length, 2);
});

test('real excerpt: wire_load fanout_length rows and driver waveform', () => {
  assert.equal(real.wireLoads.length, 1);
  assert.equal(real.wireLoads[0].name, 'Small');
  assert.equal(real.wireLoads[0].capacitance, 1.42e-5);
  assert.deepEqual(real.wireLoads[0].fanoutLength, [[1, 23.2746], [2, 32.1136]]);
  const wave = real.normalizedDriverWaveforms[0];
  assert.deepEqual(wave.index1, [0.01, 0.05]);
  assert.deepEqual(wave.values[1], [0, 0.41666667, 0.83333333]);
});

test('real excerpt: pg_pin power/ground pins are semantic, footprint kept', () => {
  const inv = realCell('sky130_fd_sc_hd__inv_2');
  assert.equal(inv.footprint, 'sky130_fd_sc_hd__inv');
  assert.deepEqual(inv.pgPins.map((p) => [p.name, p.pgType, p.voltageName]), [
    ['VGND', 'primary_ground', 'VGND'],
    ['VNB', 'nwell', 'VNB'],
    ['VPB', 'pwell', 'VPB'],
    ['VPWR', 'primary_power', 'VPWR'],
  ]);
  assert.equal(inv.pgPins[0].relatedBiasPin, 'VPB');
  assert.equal(inv.pgPins[1].physicalConnection, 'device_layer');
  // Signal pins stay separate from pg pins.
  assert.deepEqual(inv.pins.map((p) => p.name), ['A', 'Y']);
});

test('real excerpt: pin power/ground association and limits are named fields', () => {
  const y = realCell('sky130_fd_sc_hd__inv_2').pins.find((p) => p.name === 'Y');
  assert.equal(y.relatedPowerPin, 'VPWR');
  assert.equal(y.relatedGroundPin, 'VGND');
  assert.equal(y.maxTransition, 1.5);
  assert.equal(y.powerDownFunction, '!VPWR');
  assert.equal(y.timing[0].timingType, 'combinational');
});

test('real excerpt: power_lut_template resolves and indexes inherit', () => {
  assert.deepEqual(real.powerLutTemplates.map((t) => t.name), ['power_inputs_1']);
  const a = realCell('sky130_fd_sc_hd__inv_2').pins.find((p) => p.name === 'A');
  const ip = a.internalPower[0];
  assert.equal(ip.relatedPin, 'A');
  // fall_power omits index_1 in the fixture: inherited from the power template.
  assert.deepEqual(ip.fallPower.index1, [0.01, 0.05, 0.1]);
  assert.deepEqual(ip.risePower.values, [[0.005, 0.0051, 0.0052]]);
});

test('real excerpt: test_cell scan pins and its ff are semantic', () => {
  const sdf = realCell('sky130_fd_sc_hd__sdfxtp_1');
  assert.equal(sdf.testCells.length, 1);
  const tc = sdf.testCells[0];
  assert.deepEqual(tc.pins.map((p) => [p.name, p.signalType]), [
    ['Q', 'test_scan_out'], ['SCD', 'test_scan_in'], ['SCE', 'test_scan_enable'],
  ]);
  assert.deepEqual(tc.sequential.map((s) => s.kind), ['ff']);
  assert.ok(tc.ff);
  // The cell's own sequential groups are unaffected by the test_cell ones.
  assert.deepEqual(sdf.sequential.map((s) => s.kind), ['ff', 'latch', 'statetable']);
});

test('constructed in-spec type group pairs with a bus pin', () => {
  assert.deepEqual(real.types.map((t) => [t.name, t.baseType, t.bitWidth, t.bitFrom, t.bitTo, t.downto]),
    [['bus4', 'array', 4, 3, 0, true]]);
  const bus = realCell('constructed__bus_cell').pins[0];
  assert.equal(bus.kind, 'bus');
  assert.equal(bus.busType, 'bus4');
  assert.deepEqual(bus.nestedPins.map((p) => p.name), ['D[3]', 'D[0]']);
});

test('repeated simple attributes collect instead of overwriting', () => {
  const parsed = parseLibrary('library (x) { note : "a"; note : "b"; once : 1; }');
  assert.deepEqual(parsed.attributes.note, ['a', 'b']);
  assert.equal(parsed.attributes.once, 1);
});
