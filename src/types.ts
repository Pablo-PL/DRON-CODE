export type LanguageId = 'python' | 'c' | 'java' | 'javascript' | 'blocks';

export type WorldThemeId = 'lab' | 'logistics' | 'rescue' | 'eco';

export type UiMode = 'light' | 'dark';

export type TimeOfDay = 'day' | 'golden' | 'night';

export type CameraMode = 'orbit' | 'topdown' | 'follow' | 'fpv';

export type GameModeId =
  | 'campaign'
  | 'bughunt'
  | 'fault'
  | 'autograder'
  | 'duel'
  | 'rc'
  | 'eco'
  | 'farm';

export type FarmContractKind = 'harvest' | 'courier';

export type DroneUpgradeId = 'battery_pack' | 'eco_motors' | 'cargo_bay' | 'yield_boost';

export type DroneSkillId = 'skill_turbo' | 'skill_pulse' | 'skill_magnet' | 'skill_solar';

export interface DroneUpgradeBonuses {
  batteryBonus: number;
  ecoLevel: number;
  cargoCapacity: number;
  yieldMultiplier: number;
  unlockedSkills: DroneSkillId[];
}

export interface FarmProfileState {
  credits: number;
  totalEarned: number;
  contractsCompleted: number;
  harvestTier: number;
  courierTier: number;
  upgrades: Record<DroneUpgradeId, number>;
  skills: DroneSkillId[];
}

export interface FarmContractReward {
  contractKind: FarmContractKind;
  tier: number;
  baseCredits: number;
  cargoBonus: number;
  scanBonus: number;
  efficiencyBonus: number;
  multiplier: number;
  totalCredits: number;
  newBalance: number;
}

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

export type ActorId = 'player' | 'rival';

export type FaultSensorName = 'front_clear' | 'right_clear' | 'left_clear' | 'laser_ahead' | 'scan';

export type FaultKind = 'transient_false' | 'transient_true' | 'inverted_glitch' | 'scan_delay';

export interface SensorFaultRule {
  id: string;
  sensor: FaultSensorName;
  kind: FaultKind;
  /** Fault fires on turns >= startTurn matching everyNTurns (or always when everyNTurns=1). */
  startTurn: number;
  everyNTurns: number;
  /** If true, reading the sensor a 2nd time on the same turn clears the glitch (rewards defensive double-check). */
  clearsOnRecheck?: boolean;
  description: string;
}

export interface SensorFaultRecord {
  sensor: FaultSensorName;
  kind: FaultKind;
  rawValue: string;
  reportedValue: string;
  turn: number;
  mitigated: boolean;
}

export interface AutograderCaseDef {
  id: string;
  label: string;
  hidden?: boolean;
  laserPhaseShift?: number;
  batteryDelta?: number;
  gateDurationDelta?: number;
  extraWinds?: WindZoneDef[];
  faults?: SensorFaultRule[];
  maxStepsOverride?: number;
}

export type DuelKind = 'race' | 'relay';

export interface ModeRulesDef {
  defaultMode?: GameModeId;
  bugHuntTitle?: string;
  bugHuntHint?: string;
  bugHuntCode?: Partial<Record<Exclude<LanguageId, 'blocks'>, string>>;
  faults?: SensorFaultRule[];
  autograderCases?: AutograderCaseDef[];
  duelKind?: DuelKind;
  rivalScript?: string;
  ecoTargetScore?: number;
}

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
  /** Optional embedded game-mode rules (Bug Hunt, Fault Injection, Autograder, Duel, Eco). */
  modeRules?: ModeRulesDef;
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

export interface RivalDroneSnapshot {
  x: number;
  y: number;
  dir: Direction;
  carryingId: string | null;
  steps: number;
  finished: boolean;
  crashed: boolean;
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
  /** Optional multi-cargo capacity fields used when cargo_bay upgrade is active in Farm mode. */
  carryingIds?: string[];
  cargoCapacity?: number;
  solarCooldown?: number;
  /** Optional second drone state in Pojedynek / Sztafeta modes. */
  rival?: RivalDroneSnapshot;
  /** Count of injected sensor faults triggered & mitigated so far. */
  faultHits?: number;
  faultMitigated?: number;
  /** Risk-taking telemetry events (near-laser transit, wind-boost shortcut) for Eco / Time-Attack. */
  riskEvents?: number;
}

export type SimEventType =
  | 'move'
  | 'turbo_move'
  | 'turn'
  | 'pickup'
  | 'magnet_pull'
  | 'drop'
  | 'activate'
  | 'charge'
  | 'solar_charge'
  | 'wait'
  | 'scan'
  | 'pulse_scan'
  | 'wind_push'
  | 'gate_close'
  | 'sensor_fault'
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
  actorId?: ActorId;
  sensorFault?: SensorFaultRecord;
  overrideTurn?: number;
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

export interface InitialWorldPatch {
  activatedSwitches?: string[];
  openGates?: string[];
  scannedZones?: string[];
  revealed?: string[];
  gateTimers?: Record<string, number>;
}

export interface ExecutionOptions {
  maxOps?: number;
  maxActions?: number;
  maxCallDepth?: number;
  /** Hardcore deterministic variant index (0 = standard, 1..2 = phase/timing variants). */
  variant?: number;
  /** Active Fault Injection rules for Awaria / Kwarantanna mode. */
  faults?: SensorFaultRule[];
  /** Shared world state inherited from Drone A in Sztafeta (Relay) mode. */
  initialWorldPatch?: InitialWorldPatch;
  /** Actor tag attached to emitted SimEvents (defaults to 'player'). */
  actorId?: ActorId;
  /** Active Drone Upgrades & Skills (applied exclusively in Farma & Kontrakty mode). */
  upgrades?: DroneUpgradeBonuses;
}

export interface HardcoreVariantSummary {
  variant: number;
  success: boolean;
  stepsUsed: number;
  energyUsed: number;
  reason?: string;
}

export interface AutograderCaseResult {
  id: string;
  label: string;
  hidden: boolean;
  success: boolean;
  stepsUsed: number;
  energyUsed: number;
  reason: string;
  levelVariant: LevelDef;
  runResult: RunResult;
}

export interface AutograderReport {
  passed: number;
  total: number;
  grade: string;
  scorePct: number;
  cases: AutograderCaseResult[];
}

export interface DuelReport {
  kind: DuelKind;
  winner: 'player' | 'rival' | 'tie' | 'coop_win' | 'coop_fail';
  playerSuccess: boolean;
  rivalSuccess: boolean;
  playerSteps: number;
  rivalSteps: number;
  playerEnergy: number;
  rivalEnergy: number;
  summary: string;
}

export interface EcoScoreBreakdown {
  total: number;
  stepScore: number;
  energyScore: number;
  riskBonus: number;
  targetScore: number;
  grade: 'S' | 'A' | 'B' | 'C';
  beatTarget: boolean;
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
  faultStats?: { triggered: number; mitigated: number };
  autograderReport?: AutograderReport;
  duelReport?: DuelReport;
  ecoScore?: EcoScoreBreakdown;
  farmReward?: FarmContractReward;
  overrideTurn?: number;
  error?: {
    line: number;
    message: string;
    hint?: string;
    conditionContext?: string;
    phase: 'syntax' | 'runtime' | 'simulation';
  };
  outcomeReason?: string;
}

export interface ModeProgressRecord {
  completed: boolean;
  bestScore?: number;
  bestSteps?: number;
  bestEnergy?: number;
  bestGhost?: GhostStep[];
  passedSummary?: string;
  updatedAt?: string;
}

export interface LevelProgress {
  completed: boolean;
  hardcoreCompleted?: boolean;
  stars: 0 | 1 | 2 | 3;
  bestSteps: number | null;
  bestLines: number | null;
  bestEnergy: number | null;
  bestGhost?: GhostStep[];
  /** Per-mode completion badges & records (Bug Hunt, Fault, Autograder, Duel, RC, Eco, Farm). */
  modeRecords?: Partial<Record<GameModeId, ModeProgressRecord>>;
}

export interface UserProfile {
  username: string;
  createdAt: string;
  preferredLanguage: LanguageId;
  progress: Record<string, LevelProgress>;
  savedCode: Record<string, Partial<Record<LanguageId, string>>>;
  farmState?: FarmProfileState;
}
