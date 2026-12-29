export type LanguageId = 'python' | 'c' | 'java' | 'javascript' | 'blocks';

export type WorldThemeId = 'lab' | 'logistics' | 'rescue' | 'eco';

export type UiMode = 'light' | 'dark';

export type Direction = 0 | 1 | 2 | 3; // 0: North (-y), 1: East (+x), 2: South (+y), 3: West (-x)

export type TileType =
  | 'floor'
  | 'wall'
  | 'goal'
  | 'dropzone'
  | 'charger'
  | 'switch'
  | 'gate';

export interface GridPos {
  x: number;
  y: number;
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
}

export interface SwitchGateLink {
  switchPos: GridPos;
  gatePos: GridPos;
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
  /** ASCII layout: '.' floor, '#' wall, 'G' goal, 'D' dropzone, 'C' charger, 'S' switch, 'B' barrier gate */
  grid: string[];
  packages?: PackageDef[];
  lasers?: LaserDef[];
  links?: SwitchGateLink[];
  /** Max battery capacity; null/undefined means unlimited battery. */
  maxBattery?: number;
  fogOfWar?: boolean;
  /** Require all packages delivered to dropzones before goal completes. */
  requireAllPackages?: boolean;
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
  carried: boolean;
  delivered: boolean;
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

export interface WorldSnapshot {
  droneX: number;
  droneY: number;
  droneDir: Direction;
  battery: number;
  maxBattery: number | null;
  carryingId: string | null;
  turn: number;
  steps: number;
  packages: PackageState[];
  lasers: LaserState[];
  activatedSwitches: string[]; // "x,y"
  openGates: string[]; // "x,y"
  revealed: string[]; // "x,y" (used when fogOfWar is true)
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
  | 'log'
  | 'crash'
  | 'laser_hit'
  | 'battery_empty'
  | 'victory'
  | 'incomplete';

export interface SimEvent {
  type: SimEventType;
  line: number;
  message?: string;
  fromX?: number;
  fromY?: number;
  fromDir?: Direction;
  toX?: number;
  toY?: number;
  toDir?: Direction;
  packageId?: string;
  switchPos?: GridPos;
  gatePos?: GridPos;
  snapshot: WorldSnapshot;
}

export interface RunResult {
  success: boolean;
  events: SimEvent[];
  finalSnapshot: WorldSnapshot;
  starsEarned: 0 | 1 | 2 | 3;
  stepsUsed: number;
  codeLines: number;
  error?: {
    line: number;
    message: string;
    phase: 'syntax' | 'runtime' | 'simulation';
  };
  outcomeReason?: string;
}

export interface LevelProgress {
  completed: boolean;
  stars: 0 | 1 | 2 | 3;
  bestSteps: number | null;
  bestLines: number | null;
}

export interface UserProfile {
  username: string;
  createdAt: string;
  preferredLanguage: LanguageId;
  progress: Record<string, LevelProgress>;
  savedCode: Record<string, Partial<Record<LanguageId, string>>>;
}
