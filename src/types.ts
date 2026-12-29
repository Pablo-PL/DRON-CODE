export type LanguageId = 'python' | 'c' | 'java' | 'javascript' | 'blocks';

export type WorldThemeId = 'lab' | 'logistics' | 'rescue' | 'eco';

export type UiMode = 'light' | 'dark';

export type CameraMode = 'orbit' | 'topdown' | 'follow' | 'fpv';

export type Direction = 0 | 1 | 2 | 3; // 0: North (-y), 1: East (+x), 2: South (+y), 3: West (-x)

export type TileType =
  | 'floor'
  | 'wall'
  | 'goal'
  | 'dropzone'
  | 'charger'
  | 'switch'
  | 'gate'
  | 'scanzone';

export type PackageWeight = 'standard' | 'heavy' | 'fragile';

export type WindMode = 'push' | 'drain';

export interface GridPos {
  x: number;
  y: number;
}

export interface WindZoneDef {
  x: number;
  y: number;
  dir: Direction;
  mode: WindMode;
}

export interface LaserDef {
  id: string;
  x: number;
  y: number;
  axis: 'h' | 'v';
  /** Cycle length in turns (e.g. 3 means turns 0,1,2 repeat). */
  period: number;
  /** Number of turns within each cycle when the laser is ACTIVE (starts at offset). */
  activeDuration: number;
  /** Turn offset within period when active phase begins. */
  phase: number;
}

export interface PackageDef {
  id: string;
  x: number;
  y: number;
  color: 'amber' | 'cyan';
  weight?: PackageWeight;
}

export interface SwitchGateLink {
  switchPos: GridPos;
  gatePos: GridPos;
  /** If set, activating the switch opens the gate for N turns before it closes again. */
  duration?: number;
}

export interface LevelDef {
  id: string;
  chapter: number;
  chapterTitle: string;
  number: string;
  title: string;
  subtitle: string;
  briefing: string;
  hint: string;
  width: number;
  height: number;
  start: { x: number; y: number; dir: Direction };
  /** ASCII layout: '.' floor, '#' wall, 'G' goal, 'D' dropzone, 'C' charger, 'S' switch, 'B' barrier gate, 'Z' scan zone */
  grid: string[];
  packages?: PackageDef[];
  lasers?: LaserDef[];
  links?: SwitchGateLink[];
  winds?: WindZoneDef[];
  /** Max battery capacity; null/undefined means unlimited battery. */
  maxBattery?: number;
  fogOfWar?: boolean;
  /** Require all packages delivered to dropzones before goal completes. */
  requireAllPackages?: boolean;
  /** True for user-created custom / sandbox missions. */
  isCustom?: boolean;
  stars: {
    maxSteps: number;
    maxLines: number;
  };
  starterCode: Record<Exclude<LanguageId, 'blocks'>, string>;
}

export interface PackageState {
  id: string;
  x: number;
  y: number;
  color: 'amber' | 'cyan';
  weight: PackageWeight;
  carried: boolean;
  delivered: boolean;
  damaged: boolean;
}

export interface LaserState {
  id: string;
  x: number;
  y: number;
  axis: 'h' | 'v';
  active: boolean;
  warningNext: boolean;
  period: number;
  activeDuration: number;
  phase: number;
}

export interface SensorReadout {
  frontClear: boolean;
  leftClear: boolean;
  rightClear: boolean;
  laserAhead: boolean;
  atGoal: boolean;
  onPackage: boolean;
  onDropzone: boolean;
  onCharger: boolean;
  onSwitch: boolean;
  onScanZone: boolean;
  inWind: boolean;
  carrying: boolean;
  packageType: PackageWeight | 'none';
  battery: number;
  gateTimer: number;
}

export interface WorldSnapshot {
  droneX: number;
  droneY: number;
  droneDir: Direction;
  battery: number;
  maxBattery: number | null;
  energyUsed: number;
  carryingId: string | null;
  turn: number;
  steps: number;
  packages: PackageState[];
  lasers: LaserState[];
  winds: WindZoneDef[];
  activatedSwitches: string[]; // "x,y"
  openGates: string[]; // "x,y"
  /** Remaining open turns for timed gates: key "x,y" -> turns left */
  gateTimers: Record<string, number>;
  scannedZones: string[]; // "x,y"
  totalScanZones: number;
  revealed: string[]; // "x,y" (used when fogOfWar is true)
  rthTriggered: boolean;
  sensors: SensorReadout;
}

export type SimEventType =
  | 'move'
  | 'turn'
  | 'pickup'
  | 'drop'
  | 'activate'
  | 'charge'
  | 'wait'
  | 'scan'
  | 'wind_push'
  | 'gate_close'
  | 'log'
  | 'crash'
  | 'cargo_damaged'
  | 'laser_hit'
  | 'battery_empty'
  | 'victory'
  | 'incomplete';

export interface SimEvent {
  type: SimEventType;
  line: number;
  turn: number;
  message?: string;
  hint?: string;
  fromX?: number;
  fromY?: number;
  fromDir?: Direction;
  toX?: number;
  toY?: number;
  toDir?: Direction;
  packageId?: string;
  switchPos?: GridPos;
  gatePos?: GridPos;
  /** Snapshot of local VM variables at the moment this event fired */
  variables?: Record<string, string>;
  snapshot: WorldSnapshot;
}

export interface GhostStep {
  x: number;
  y: number;
  dir: Direction;
  turn: number;
  carrying: boolean;
}

export interface ExecutionOptions {
  maxOps?: number;
  maxActions?: number;
  maxCallDepth?: number;
  /** Hardcore deterministic variant index (0 = standard, 1..2 = phase/timing variants). */
  variant?: number;
}

export interface HardcoreVariantSummary {
  variant: number;
  success: boolean;
  stepsUsed: number;
  energyUsed: number;
  reason?: string;
}

export interface RunResult {
  success: boolean;
  events: SimEvent[];
  finalSnapshot: WorldSnapshot;
  starsEarned: 0 | 1 | 2 | 3;
  stepsUsed: number;
  codeLines: number;
  energyUsed: number;
  limitExceeded?: boolean;
  ghostTrace: GhostStep[];
  hardcoreSummary?: HardcoreVariantSummary[];
  error?: {
    line: number;
    message: string;
    hint?: string;
    conditionContext?: string;
    phase: 'syntax' | 'runtime' | 'simulation';
  };
  outcomeReason?: string;
}

export interface LevelProgress {
  completed: boolean;
  hardcoreCompleted?: boolean;
  stars: 0 | 1 | 2 | 3;
  bestSteps: number | null;
  bestLines: number | null;
  bestEnergy: number | null;
  bestGhost?: GhostStep[];
}

export interface UserProfile {
  username: string;
  createdAt: string;
  preferredLanguage: LanguageId;
  progress: Record<string, LevelProgress>;
  savedCode: Record<string, Partial<Record<LanguageId, string>>>;
}
