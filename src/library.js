import { parseLiberty, childGroups, firstGroup, simpleValue, complexValues } from './parser.js';
import { LibertySyntaxError } from './errors.js';

function coerce(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

function toNumberOrNull(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))) return Number(value);
  return null;
}

/** Simple/complex attributes of a group as a plain object. Complex values stay arrays.
 * A repeated attribute name (real libraries repeat e.g. `voltage_map(...)`,
 * `define(...)`, `fanout_length(...)`, and table `values(...)` rows) collects
 * into an array of occurrences instead of silently keeping only the last one. */
export function attributesOf(node) {
  const out = {};
  for (const child of node?.children ?? []) {
    let value;
    if (child.type === 'simple') value = coerce(child.value);
    else if (child.type === 'complex') value = child.values.map(coerce);
    else continue;
    if (Object.prototype.hasOwnProperty.call(out, child.name)) {
      if (Array.isArray(out[child.name]) && out[child.name].__repeated) out[child.name].push(value);
      else { const arr = [out[child.name], value]; arr.__repeated = true; out[child.name] = arr; }
    } else out[child.name] = value;
  }
  // Strip the internal marker so results deep-equal plain arrays.
  for (const v of Object.values(out)) if (Array.isArray(v)) delete v.__repeated;
  return out;
}

/**
 * Flatten a complex attribute's values into numbers. Handles the very common
 * Liberty idiom of comma-separated numbers inside one quoted string:
 *   index_1 ("0.001, 0.01, 0.1");
 */
export function flattenNumbers(values) {
  const out = [];
  for (const v of values ?? []) {
    if (typeof v === 'number') { out.push(v); continue; }
    if (typeof v === 'string') {
      for (const part of v.split(',')) {
        const trimmed = part.trim();
        if (trimmed === '') continue;
        const n = Number(trimmed);
        if (!Number.isNaN(n)) out.push(n);
      }
    }
  }
  return out;
}

function parseTable(group, templatesByName) {
  if (!group) return null;
  const template = group.values[0] ?? null;
  const tmpl = template != null ? templatesByName.get(String(template)) : undefined;
  let index1 = flattenNumbers(complexValues(group, 'index_1'));
  let index2 = flattenNumbers(complexValues(group, 'index_2'));
  const index3 = flattenNumbers(complexValues(group, 'index_3'));
  // Tables may omit indexes and inherit them from their lu_table_template.
  if (index1.length === 0 && tmpl) index1 = [...tmpl.index_1];
  if (index2.length === 0 && tmpl) index2 = [...tmpl.index_2];
  let values = (group.children ?? [])
    .filter((c) => c.type === 'complex' && c.name === 'values')
    .map((c) => flattenNumbers(c.values));
  // Some generators emit one flat values(...) for a whole 2D table; reshape it.
  if (values.length === 1 && index1.length > 1 && index2.length > 1
      && values[0].length === index1.length * index2.length) {
    const flat = values[0];
    values = index1.map((_, r) => flat.slice(r * index2.length, (r + 1) * index2.length));
  }
  return {
    template,
    index1,
    index2,
    index_1: index1,
    index_2: index2,
    ...(index3.length ? { index3, index_3: index3 } : {}),
    values,
    attributes: attributesOf(group),
    raw: group,
  };
}

function parseTiming(group, templatesByName) {
  const attrs = attributesOf(group);
  return {
    relatedPin: simpleValue(group, 'related_pin') ?? null,
    relatedPowerPin: simpleValue(group, 'related_power_pin') ?? null,
    relatedGroundPin: simpleValue(group, 'related_ground_pin') ?? null,
    timingSense: simpleValue(group, 'timing_sense') ?? null,
    timingType: simpleValue(group, 'timing_type') ?? null,
    when: simpleValue(group, 'when') ?? null,
    sdfCond: simpleValue(group, 'sdf_cond') ?? null,
    cellRise: parseTable(firstGroup(group, 'cell_rise'), templatesByName),
    cellFall: parseTable(firstGroup(group, 'cell_fall'), templatesByName),
    riseTransition: parseTable(firstGroup(group, 'rise_transition'), templatesByName),
    fallTransition: parseTable(firstGroup(group, 'fall_transition'), templatesByName),
    riseConstraint: parseTable(firstGroup(group, 'rise_constraint'), templatesByName),
    fallConstraint: parseTable(firstGroup(group, 'fall_constraint'), templatesByName),
    attributes: attrs,
    raw: group,
  };
}

function parseInternalPower(group, templatesByName) {
  return {
    relatedPin: simpleValue(group, 'related_pin') ?? null,
    relatedPowerPin: simpleValue(group, 'related_power_pin') ?? null,
    relatedGroundPin: simpleValue(group, 'related_ground_pin') ?? null,
    when: simpleValue(group, 'when') ?? null,
    risePower: parseTable(firstGroup(group, 'rise_power'), templatesByName),
    fallPower: parseTable(firstGroup(group, 'fall_power'), templatesByName),
    attributes: attributesOf(group),
    raw: group,
  };
}

function parsePin(group, kind, templatesByName) {
  const attrs = attributesOf(group);
  const nested = [
    ...childGroups(group, 'pin').map((g) => parsePin(g, 'pin', templatesByName)),
    ...childGroups(group, 'bus').map((g) => parsePin(g, 'bus', templatesByName)),
    ...childGroups(group, 'bundle').map((g) => parsePin(g, 'bundle', templatesByName)),
  ];
  const members = complexValues(group, 'members') ?? null;
  return {
    name: group.values[0] ?? null,
    kind,
    direction: simpleValue(group, 'direction') ?? null,
    capacitance: toNumberOrNull(simpleValue(group, 'capacitance')),
    riseCapacitance: toNumberOrNull(simpleValue(group, 'rise_capacitance')),
    fallCapacitance: toNumberOrNull(simpleValue(group, 'fall_capacitance')),
    maxCapacitance: toNumberOrNull(simpleValue(group, 'max_capacitance')),
    maxTransition: toNumberOrNull(simpleValue(group, 'max_transition')),
    minTransition: toNumberOrNull(simpleValue(group, 'min_transition')),
    relatedPowerPin: simpleValue(group, 'related_power_pin') ?? null,
    relatedGroundPin: simpleValue(group, 'related_ground_pin') ?? null,
    powerDownFunction: simpleValue(group, 'power_down_function') ?? null,
    threeState: simpleValue(group, 'three_state') ?? null,
    signalType: simpleValue(group, 'signal_type') ?? null,
    function: simpleValue(group, 'function') ?? null,
    clock: coerce(simpleValue(group, 'clock')) ?? null,
    busType: simpleValue(group, 'bus_type') ?? null,
    members,
    nestedPins: nested,
    timing: childGroups(group, 'timing').map((g) => parseTiming(g, templatesByName)),
    internalPower: childGroups(group, 'internal_power').map((g) => parseInternalPower(g, templatesByName)),
    attributes: attrs,
    raw: group,
  };
}

function parsePgPin(group) {
  return {
    name: group.values[0] ?? null,
    pgType: simpleValue(group, 'pg_type') ?? null,
    voltageName: simpleValue(group, 'voltage_name') ?? null,
    relatedBiasPin: simpleValue(group, 'related_bias_pin') ?? null,
    physicalConnection: simpleValue(group, 'physical_connection') ?? null,
    attributes: attributesOf(group),
    raw: group,
  };
}

function sequentialOf(group) {
  const out = [];
  for (const kind of ['ff', 'ff_bank', 'latch', 'latch_bank', 'statetable']) {
    for (const g of childGroups(group, kind)) {
      out.push({ kind, values: g.values, attributes: attributesOf(g), raw: g });
    }
  }
  return out;
}

function parseTestCell(group, templatesByName) {
  return {
    pins: [
      ...childGroups(group, 'pin').map((g) => parsePin(g, 'pin', templatesByName)),
      ...childGroups(group, 'bus').map((g) => parsePin(g, 'bus', templatesByName)),
      ...childGroups(group, 'bundle').map((g) => parsePin(g, 'bundle', templatesByName)),
    ],
    pgPins: childGroups(group, 'pg_pin').map(parsePgPin),
    ff: firstGroup(group, 'ff') ?? firstGroup(group, 'ff_bank'),
    latch: firstGroup(group, 'latch') ?? firstGroup(group, 'latch_bank'),
    statetable: firstGroup(group, 'statetable'),
    sequential: sequentialOf(group),
    attributes: attributesOf(group),
    raw: group,
  };
}

function parseCell(group, templatesByName) {
  const attrs = attributesOf(group);
  const sequential = sequentialOf(group);
  const leakageGroups = childGroups(group, 'leakage_power').map((g) => ({
    when: simpleValue(g, 'when') ?? null,
    value: toNumberOrNull(simpleValue(g, 'value')),
    attributes: attributesOf(g),
    raw: g,
  }));
  return {
    name: group.values[0] ?? null,
    area: toNumberOrNull(simpleValue(group, 'area')),
    leakage: toNumberOrNull(simpleValue(group, 'cell_leakage_power')),
    leakagePower: leakageGroups,
    dontUse: coerce(simpleValue(group, 'dont_use')) ?? null,
    footprint: simpleValue(group, 'cell_footprint') ?? null,
    pgPins: childGroups(group, 'pg_pin').map(parsePgPin),
    testCells: childGroups(group, 'test_cell').map((g) => parseTestCell(g, templatesByName)),
    pins: [
      ...childGroups(group, 'pin').map((g) => parsePin(g, 'pin', templatesByName)),
      ...childGroups(group, 'bus').map((g) => parsePin(g, 'bus', templatesByName)),
      ...childGroups(group, 'bundle').map((g) => parsePin(g, 'bundle', templatesByName)),
    ],
    ff: firstGroup(group, 'ff') ?? firstGroup(group, 'ff_bank'),
    latch: firstGroup(group, 'latch') ?? firstGroup(group, 'latch_bank'),
    statetable: firstGroup(group, 'statetable'),
    sequential,
    attributes: attrs,
    raw: group,
  };
}

/**
 * Parse Liberty text into a semantic library model. The raw AST of the
 * library group is kept on `.raw` (and the whole document on `.document`),
 * so groups this layer does not interpret — CCS/CCSN waveform groups,
 * vendor extensions, unknown attributes — are never lost.
 *
 * Throws LibertySyntaxError on malformed input unless { tolerant: true },
 * in which case problems land in `.diagnostics`.
 */
export function parseLibrary(text, options = {}) {
  const document = parseLiberty(text, options);
  const library = firstGroup(document, 'library');
  if (!library) {
    const err = new LibertySyntaxError('No top-level library group found', 1, 1);
    if (!options.tolerant) throw err;
    return {
      name: null, attributes: {}, operatingConditions: [], luTableTemplates: [],
      powerLutTemplates: [], defines: [], voltageMaps: [], wireLoads: [],
      normalizedDriverWaveforms: [], types: [],
      cells: [], diagnostics: [...document.diagnostics, { message: err.message, line: 1, column: 1 }],
      raw: null, document,
    };
  }

  const operatingConditions = childGroups(library, 'operating_conditions').map((g) => ({
    name: g.values[0] ?? null,
    attributes: attributesOf(g),
    raw: g,
  }));

  const parseTemplate = (g) => {
    const attrs = attributesOf(g);
    const index1 = flattenNumbers(complexValues(g, 'index_1'));
    const index2 = flattenNumbers(complexValues(g, 'index_2'));
    const index3 = flattenNumbers(complexValues(g, 'index_3'));
    return {
      name: g.values[0] ?? null,
      variable_1: simpleValue(g, 'variable_1') ?? null,
      variable_2: simpleValue(g, 'variable_2') ?? null,
      variable_3: simpleValue(g, 'variable_3') ?? null,
      index_1: index1,
      index_2: index2,
      ...(index3.length ? { index_3: index3 } : {}),
      index1,
      index2,
      attributes: attrs,
      raw: g,
    };
  };
  const luTableTemplates = childGroups(library, 'lu_table_template').map(parseTemplate);
  // Internal-power tables reference power_lut_templates by name, so they must
  // be in the same lookup or template-inherited indexes are lost.
  const powerLutTemplates = childGroups(library, 'power_lut_template').map(parseTemplate);
  const templatesByName = new Map(
    [...luTableTemplates, ...powerLutTemplates].map((t) => [String(t.name), t]),
  );

  const defines = (library.children ?? [])
    .filter((c) => c.type === 'complex' && c.name === 'define')
    .map((c) => ({ name: c.values[0] ?? null, group: c.values[1] ?? null, type: c.values[2] ?? null, values: c.values, raw: c }));
  const voltageMaps = (library.children ?? [])
    .filter((c) => c.type === 'complex' && c.name === 'voltage_map')
    .map((c) => ({ name: c.values[0] ?? null, voltage: toNumberOrNull(c.values[1]), values: c.values, raw: c }));
  const wireLoads = childGroups(library, 'wire_load').map((g) => ({
    name: g.values[0] ?? null,
    capacitance: toNumberOrNull(simpleValue(g, 'capacitance')),
    resistance: toNumberOrNull(simpleValue(g, 'resistance')),
    slope: toNumberOrNull(simpleValue(g, 'slope')),
    fanoutLength: (g.children ?? [])
      .filter((c) => c.type === 'complex' && c.name === 'fanout_length')
      .map((c) => c.values),
    attributes: attributesOf(g),
    raw: g,
  }));
  const normalizedDriverWaveforms = childGroups(library, 'normalized_driver_waveform')
    .map((g) => parseTable(g, templatesByName));
  const types = childGroups(library, 'type').map((g) => ({
    name: g.values[0] ?? null,
    baseType: simpleValue(g, 'base_type') ?? null,
    dataType: simpleValue(g, 'data_type') ?? null,
    bitWidth: toNumberOrNull(simpleValue(g, 'bit_width')),
    bitFrom: toNumberOrNull(simpleValue(g, 'bit_from')),
    bitTo: toNumberOrNull(simpleValue(g, 'bit_to')),
    downto: coerce(simpleValue(g, 'downto')) ?? null,
    attributes: attributesOf(g),
    raw: g,
  }));

  return {
    name: library.values[0] ?? null,
    attributes: attributesOf(library),
    operatingConditions,
    luTableTemplates,
    powerLutTemplates,
    defines,
    voltageMaps,
    wireLoads,
    normalizedDriverWaveforms,
    types,
    cells: childGroups(library, 'cell').map((g) => parseCell(g, templatesByName)),
    diagnostics: document.diagnostics,
    raw: library,
    document,
  };
}
