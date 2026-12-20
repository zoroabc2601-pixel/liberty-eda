export type LibertyValue = string | number;

export interface Diagnostic {
  message: string;
  line: number;
  column: number;
}

export interface RootNode {
  type: 'root';
  children: LibertyNode[];
  diagnostics: Diagnostic[];
}

export interface GroupNode {
  type: 'group';
  name: string;
  values: LibertyValue[];
  children: LibertyNode[];
  line: number;
  column: number;
}

export interface SimpleNode {
  type: 'simple';
  name: string;
  value: LibertyValue;
  line: number;
  column: number;
}

export interface ComplexNode {
  type: 'complex';
  name: string;
  values: LibertyValue[];
  line: number;
  column: number;
}

export type LibertyNode = GroupNode | SimpleNode | ComplexNode;

export interface ParseOptions {
  /** Collect diagnostics and recover from malformed statements instead of throwing. */
  tolerant?: boolean;
}

export interface Token {
  type: 'identifier' | 'string' | 'number' | 'punct' | 'eof';
  value: string | number | null;
  line: number;
  column: number;
}

export declare class LibertySyntaxError extends Error {
  line: number;
  column: number;
  constructor(message: string, line: number, column: number);
}

export declare function tokenize(text: string, options?: ParseOptions & { diagnostics?: Diagnostic[] }): Token[];
export declare function parseLiberty(text: string, options?: ParseOptions): RootNode;
export declare function childGroups(node: { children?: LibertyNode[] } | null | undefined, name: string): GroupNode[];
export declare function firstGroup(node: { children?: LibertyNode[] } | null | undefined, name: string): GroupNode | null;
export declare function simpleValue(node: { children?: LibertyNode[] } | null | undefined, name: string): LibertyValue | undefined;
export declare function complexValues(node: { children?: LibertyNode[] } | null | undefined, name: string): LibertyValue[] | undefined;
export declare function attributesOf(node: { children?: LibertyNode[] } | null | undefined): Record<string, unknown>;
export declare function flattenNumbers(values: LibertyValue[] | undefined): number[];

export interface LookupTable {
  template: LibertyValue | null;
  index1: number[];
  index2: number[];
  index_1: number[];
  index_2: number[];
  index3?: number[];
  index_3?: number[];
  values: number[][];
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface TimingArc {
  relatedPin: LibertyValue | null;
  relatedPowerPin: LibertyValue | null;
  relatedGroundPin: LibertyValue | null;
  timingSense: LibertyValue | null;
  timingType: LibertyValue | null;
  when: LibertyValue | null;
  sdfCond: LibertyValue | null;
  cellRise: LookupTable | null;
  cellFall: LookupTable | null;
  riseTransition: LookupTable | null;
  fallTransition: LookupTable | null;
  riseConstraint: LookupTable | null;
  fallConstraint: LookupTable | null;
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface InternalPower {
  relatedPin: LibertyValue | null;
  relatedPowerPin: LibertyValue | null;
  relatedGroundPin: LibertyValue | null;
  when: LibertyValue | null;
  risePower: LookupTable | null;
  fallPower: LookupTable | null;
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface Pin {
  name: LibertyValue | null;
  kind: 'pin' | 'bus' | 'bundle';
  direction: LibertyValue | null;
  capacitance: number | null;
  riseCapacitance: number | null;
  fallCapacitance: number | null;
  maxCapacitance: number | null;
  maxTransition: number | null;
  minTransition: number | null;
  relatedPowerPin: LibertyValue | null;
  relatedGroundPin: LibertyValue | null;
  powerDownFunction: LibertyValue | null;
  threeState: LibertyValue | null;
  signalType: LibertyValue | null;
  function: LibertyValue | null;
  clock: boolean | LibertyValue | null;
  busType: LibertyValue | null;
  members: LibertyValue[] | null;
  nestedPins: Pin[];
  timing: TimingArc[];
  internalPower: InternalPower[];
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface SequentialGroup {
  kind: string;
  values: LibertyValue[];
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface PgPin {
  name: LibertyValue | null;
  pgType: LibertyValue | null;
  voltageName: LibertyValue | null;
  relatedBiasPin: LibertyValue | null;
  physicalConnection: LibertyValue | null;
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface TestCell {
  pins: Pin[];
  pgPins: PgPin[];
  ff: GroupNode | null;
  latch: GroupNode | null;
  statetable: GroupNode | null;
  sequential: SequentialGroup[];
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface Cell {
  name: LibertyValue | null;
  area: number | null;
  leakage: number | null;
  leakagePower: Array<{ when: LibertyValue | null; value: number | null; attributes: Record<string, unknown>; raw: GroupNode }>;
  dontUse: boolean | LibertyValue | null;
  footprint: LibertyValue | null;
  pgPins: PgPin[];
  testCells: TestCell[];
  pins: Pin[];
  ff: GroupNode | null;
  latch: GroupNode | null;
  statetable: GroupNode | null;
  sequential: SequentialGroup[];
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface OperatingConditions {
  name: LibertyValue | null;
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface LuTableTemplate {
  name: LibertyValue | null;
  variable_1: LibertyValue | null;
  variable_2: LibertyValue | null;
  variable_3: LibertyValue | null;
  index_1: number[];
  index_2: number[];
  index_3?: number[];
  index1: number[];
  index2: number[];
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface Define {
  name: LibertyValue | null;
  group: LibertyValue | null;
  type: LibertyValue | null;
  values: LibertyValue[];
  raw: ComplexNode;
}

export interface VoltageMap {
  name: LibertyValue | null;
  voltage: number | null;
  values: LibertyValue[];
  raw: ComplexNode;
}

export interface WireLoad {
  name: LibertyValue | null;
  capacitance: number | null;
  resistance: number | null;
  slope: number | null;
  fanoutLength: LibertyValue[][];
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface BusType {
  name: LibertyValue | null;
  baseType: LibertyValue | null;
  dataType: LibertyValue | null;
  bitWidth: number | null;
  bitFrom: number | null;
  bitTo: number | null;
  downto: boolean | LibertyValue | null;
  attributes: Record<string, unknown>;
  raw: GroupNode;
}

export interface LibertyLibrary {
  name: LibertyValue | null;
  attributes: Record<string, unknown>;
  operatingConditions: OperatingConditions[];
  luTableTemplates: LuTableTemplate[];
  powerLutTemplates: LuTableTemplate[];
  defines: Define[];
  voltageMaps: VoltageMap[];
  wireLoads: WireLoad[];
  normalizedDriverWaveforms: LookupTable[];
  types: BusType[];
  cells: Cell[];
  diagnostics: Diagnostic[];
  raw: GroupNode | null;
  document: RootNode;
}

export declare function parseLibrary(text: string, options?: ParseOptions): LibertyLibrary;

export interface InterpolateTableInput {
  index1?: number[];
  index2?: number[];
  index_1?: number[];
  index_2?: number[];
  values: number[][] | number[];
}

/** Bilinear interpolation with edge clamping; exact at grid points. */
export declare function interpolateTable(table: InterpolateTableInput, x: number, y?: number): number;
