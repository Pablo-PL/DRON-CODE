import {
  ActorId,
  Direction,
  DroneSkillId,
  DroneUpgradeBonuses,
  FaultSensorName,
  GhostStep,
  InitialWorldPatch,
  LaserDef,
  LaserState,
  LevelDef,
  PackageState,
  PackageWeight,
  SensorFaultRule,
  SensorReadout,
  SimEvent,
  TileType,
  WindZoneDef,
  WorldSnapshot,
} from '../types';

export interface SimulatorOptions {
  maxActions?: number;
  faults?: SensorFaultRule[];
  initialWorldPatch?: InitialWorldPatch;
  actorId?: ActorId;
  overrideTurn?: number;
  upgrades?: DroneUpgradeBonuses;
}

export const DIR_DELTAS: Record<Direction, { dx: number; dy: number }> = {
  0: { dx: 0, dy: -1 }, // North
  1: { dx: 1, dy: 0 },  // East
  2: { dx: 0, dy: 1 },  // South
  3: { dx: -1, dy: 0 }, // West
};

export const DIR_NAMES: Record<Direction, string> = {
  0: 'N',
  1: 'E',
  2: 'S',
  3: 'W',
};

export function posKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function charToTile(ch: string): TileType {
  switch (ch) {
    case '#':
      return 'wall';
    case 'G':
      return 'goal';
    case 'D':
      return 'dropzone';
    case 'C':
      return 'charger';
    case 'S':
      return 'switch';
    case 'B':
      return 'gate';
    case 'Z':
      return 'scanzone';
    default:
      return 'floor';
  }
}

export function isLaserActiveAtTurn(laser: LaserDef, turn: number): boolean {
  const mod = (((turn - laser.phase) % laser.period) + laser.period) % laser.period;
  return mod < laser.activeDuration;
}

/**
 * Produces a deterministic Hardcore variant of a level (shifted laser phases / wind / timed gate shifts)
 * so scripts must react to sensors instead of hardcoding fixed waits.
 */
export function buildLevelVariant(level: LevelDef, variant: number): LevelDef {
  if (!variant || variant <= 0) return level;

  const shiftedLasers = level.lasers?.map((l, idx) => ({
    ...l,
    phase: (l.phase + variant + idx) % l.period,
  }));

  const shiftedLinks = level.links?.map((lk) => ({
    ...lk,
    duration: lk.duration ? Math.max(4, lk.duration - (variant === 2 ? 1 : 0)) : undefined,
  }));

  return {
    ...level,
    lasers: shiftedLasers,
    links: shiftedLinks,
  };
}

export class DroneSimulator {
  readonly level: LevelDef;
  private tiles: TileType[][];
  private droneX: number;
  private droneY: number;
  private droneDir: Direction;
  private battery: number;
  private maxBattery: number | null;
  private energyUsed = 0;
  private carryingId: string | null = null;
  private carryingIds: string[] = [];
  private readonly cargoCapacity: number;
  private readonly ecoLevel: number;
  private readonly unlockedSkills: Set<DroneSkillId>;
  private solarCooldown = 0;
  private movesMade = 0;
  private turn = 0;
  private steps = 0;
  private packages: PackageState[];
  private laserDefs: LaserDef[];
  private windDefs: WindZoneDef[];
  private totalScanZones = 0;
  private scannedZones = new Set<string>();
  private activatedSwitches = new Set<string>();
  private openGates = new Set<string>();
  private gateTimers = new Map<string, number>();
  private droppedOutsideDropzone = new Set<string>();
  private revealed = new Set<string>();
  private rthTriggered = false;
  private events: SimEvent[] = [];
  private ghostTrace: GhostStep[] = [];
  private terminated = false;
  private won = false;
  private failureReason: string | null = null;
  private failureHint: string | undefined;
  private failureConditionContext: string | undefined;
  private failureLine = 1;
  private limitHit = false;
  private readonly maxActions: number;
  private readonly faultRules: SensorFaultRule[];
  private readonly actorId: ActorId;
  private overrideTurn: number | undefined;
  private sensorReadCounts = new Map<string, number>();
  private glitchedKeys = new Set<string>();
  private lastScanGlitchPosKey: string | null = null;
  private faultHits = 0;
  private faultMitigated = 0;
  private riskEvents = 0;
  private variableProvider: (() => Record<string, string>) | null = null;

  constructor(level: LevelDef, maxActionsOrOpts: number | SimulatorOptions = 400) {
    const opts: SimulatorOptions =
      typeof maxActionsOrOpts === 'number' ? { maxActions: maxActionsOrOpts } : maxActionsOrOpts;
    this.level = level;
    this.maxActions = opts.maxActions ?? 400;
    this.faultRules = opts.faults ?? [];
    this.actorId = opts.actorId ?? 'player';
    this.overrideTurn = opts.overrideTurn;
    this.cargoCapacity = Math.max(1, opts.upgrades?.cargoCapacity ?? 1);
    this.ecoLevel = Math.max(0, opts.upgrades?.ecoLevel ?? 0);
    this.unlockedSkills = new Set(opts.upgrades?.unlockedSkills ?? []);
    this.tiles = level.grid.map((row) => Array.from(row).map(charToTile));
    this.droneX = level.start.x;
    this.droneY = level.start.y;
    this.droneDir = level.start.dir;
    const batBonus = opts.upgrades?.batteryBonus ?? 0;
    this.maxBattery = level.maxBattery != null ? level.maxBattery + batBonus : null;
    this.battery = this.maxBattery ?? 100;
    this.packages = (level.packages ?? []).map((p) => ({
      ...p,
      weight: p.weight ?? 'standard',
      carried: false,
      delivered: false,
      damaged: false,
    }));
    this.laserDefs = level.lasers ?? [];
    this.windDefs = level.winds ?? [];

    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        if (this.tiles[y][x] === 'scanzone') {
          this.totalScanZones++;
        }
      }
    }

    if (opts.initialWorldPatch) {
      for (const k of opts.initialWorldPatch.activatedSwitches ?? []) this.activatedSwitches.add(k);
      for (const k of opts.initialWorldPatch.openGates ?? []) this.openGates.add(k);
      for (const k of opts.initialWorldPatch.scannedZones ?? []) this.scannedZones.add(k);
      for (const k of opts.initialWorldPatch.revealed ?? []) this.revealed.add(k);
      for (const [k, v] of Object.entries(opts.initialWorldPatch.gateTimers ?? {})) {
        if (v > 0) this.gateTimers.set(k, v);
      }
    }

    if (level.fogOfWar) {
      this.revealAround(this.droneX, this.droneY, 1);
    }

    this.ghostTrace.push({
      x: this.droneX,
      y: this.droneY,
      dir: this.droneDir,
      turn: 0,
      carrying: false,
    });
  }

  /**
   * Restores simulator state from a WorldSnapshot so RC manual override can directly
   * take over flight from any turn on the execution timeline.
   */
  restoreFromSnapshot(snap: WorldSnapshot, overrideTurn?: number): void {
    this.droneX = snap.droneX;
    this.droneY = snap.droneY;
    this.droneDir = snap.droneDir;
    this.battery = snap.battery;
    this.maxBattery = snap.maxBattery;
    this.energyUsed = snap.energyUsed;
    this.carryingId = snap.carryingId;
    this.carryingIds = snap.carryingIds ? [...snap.carryingIds] : snap.carryingId ? [snap.carryingId] : [];
    this.solarCooldown = snap.solarCooldown ?? 0;
    this.turn = snap.turn;
    this.steps = snap.steps;
    this.packages = snap.packages.map((p) => ({ ...p }));
    this.activatedSwitches = new Set(snap.activatedSwitches);
    this.openGates = new Set(snap.openGates);
    this.gateTimers = new Map(Object.entries(snap.gateTimers).map(([k, v]) => [k, v]));
    this.scannedZones = new Set(snap.scannedZones);
    this.revealed = new Set(snap.revealed);
    this.rthTriggered = false;
    this.faultHits = snap.faultHits ?? 0;
    this.faultMitigated = snap.faultMitigated ?? 0;
    this.riskEvents = snap.riskEvents ?? 0;
    this.sensorReadCounts.clear();
    this.glitchedKeys.clear();
    this.lastScanGlitchPosKey = null;
    this.droppedOutsideDropzone.clear();
    this.terminated = false;
    this.won = false;
    this.failureReason = null;
    this.failureHint = undefined;
    this.failureConditionContext = undefined;
    this.limitHit = false;
    this.overrideTurn = overrideTurn ?? snap.turn;
    this.events = [];
    this.ghostTrace = [
      {
        x: this.droneX,
        y: this.droneY,
        dir: this.droneDir,
        turn: this.turn,
        carrying: this.carryingId !== null,
      },
    ];
  }

  /** Exports shared world mutations (opened gates, activated switches, scanned zones, fog) for Relay handoff. */
  getWorldPatch(): InitialWorldPatch {
    const timers: Record<string, number> = {};
    for (const [k, v] of this.gateTimers.entries()) timers[k] = v;
    return {
      activatedSwitches: Array.from(this.activatedSwitches),
      openGates: Array.from(this.openGates),
      scannedZones: Array.from(this.scannedZones),
      revealed: Array.from(this.revealed),
      gateTimers: timers,
    };
  }

  getFaultStats(): { triggered: number; mitigated: number } {
    return { triggered: this.faultHits, mitigated: this.faultMitigated };
  }

  getRiskEvents(): number {
    return this.riskEvents;
  }

  private pushEvent(ev: SimEvent): void {
    if (!ev.actorId) ev.actorId = this.actorId;
    if (this.overrideTurn !== undefined && ev.overrideTurn === undefined && ev.turn >= this.overrideTurn) {
      ev.overrideTurn = this.overrideTurn;
    }
    this.events.push(ev);
  }

  setVariableProvider(fn: () => Record<string, string>): void {
    this.variableProvider = fn;
  }

  private captureVariables(): Record<string, string> | undefined {
    return this.variableProvider ? this.variableProvider() : undefined;
  }

  get isTerminated(): boolean {
    return this.terminated;
  }

  get hasWon(): boolean {
    return this.won;
  }

  get failMessage(): string | null {
    return this.failureReason;
  }

  get failHint(): string | undefined {
    return this.failureHint;
  }

  get failConditionContext(): string | undefined {
    return this.failureConditionContext;
  }

  get failLine(): number {
    return this.failureLine;
  }

  get didHitLimit(): boolean {
    return this.limitHit;
  }

  get stepsCount(): number {
    return this.steps;
  }

  get totalEnergyUsed(): number {
    return this.energyUsed;
  }

  getEvents(): SimEvent[] {
    return this.events;
  }

  getGhostTrace(): GhostStep[] {
    return this.ghostTrace;
  }

  private getLaserStates(): LaserState[] {
    return this.laserDefs.map((l) => ({
      ...l,
      active: isLaserActiveAtTurn(l, this.turn),
      warningNext: !isLaserActiveAtTurn(l, this.turn) && isLaserActiveAtTurn(l, this.turn + 1),
    }));
  }

  /** Pure non-mutating sensor snapshot for HUD/timeline (never triggers Fault Injection counters). */
  private getSensors(): SensorReadout {
    return {
      frontClear: this.rawFrontClear(),
      leftClear: this.rawLeftClear(),
      rightClear: this.rawRightClear(),
      laserAhead: this.rawLaserAhead(),
      atGoal: this.atGoal(),
      onPackage: this.onPackage(),
      onDropzone: this.onDropzone(),
      onCharger: this.onCharger(),
      onSwitch: this.onSwitch(),
      onScanZone: this.onScanZone(),
      inWind: this.inWind(),
      carrying: this.isCarrying(),
      packageType: this.getPackageType(),
      battery: this.battery,
      gateTimer: this.getGateTimer(),
    };
  }

  getSnapshot(): WorldSnapshot {
    const timersObj: Record<string, number> = {};
    for (const [k, v] of this.gateTimers.entries()) {
      timersObj[k] = v;
    }
    return {
      droneX: this.droneX,
      droneY: this.droneY,
      droneDir: this.droneDir,
      battery: this.battery,
      maxBattery: this.maxBattery,
      energyUsed: this.energyUsed,
      carryingId: this.carryingId,
      carryingIds: [...this.carryingIds],
      cargoCapacity: this.cargoCapacity,
      solarCooldown: this.solarCooldown,
      turn: this.turn,
      steps: this.steps,
      packages: this.packages.map((p) => ({ ...p })),
      lasers: this.getLaserStates(),
      winds: this.windDefs.map((w) => ({ ...w })),
      activatedSwitches: Array.from(this.activatedSwitches),
      openGates: Array.from(this.openGates),
      gateTimers: timersObj,
      scannedZones: Array.from(this.scannedZones),
      totalScanZones: this.totalScanZones,
      revealed: Array.from(this.revealed),
      rthTriggered: this.rthTriggered,
      sensors: this.getSensors(),
      faultHits: this.faultHits,
      faultMitigated: this.faultMitigated,
      riskEvents: this.riskEvents,
    };
  }

  private inBounds(x: number, y: number): boolean {
    return y >= 0 && y < this.level.height && x >= 0 && x < this.level.width;
  }

  getTile(x: number, y: number): TileType | 'void' {
    if (!this.inBounds(x, y)) return 'void';
    return this.tiles[y][x];
  }

  private isBlocked(x: number, y: number): boolean {
    const tile = this.getTile(x, y);
    if (tile === 'void' || tile === 'wall') return true;
    if (tile === 'gate' && !this.openGates.has(posKey(x, y))) return true;
    return false;
  }

  private getLaserAt(x: number, y: number): LaserDef | undefined {
    return this.laserDefs.find((l) => l.x === x && l.y === y);
  }

  private getWindAt(x: number, y: number): WindZoneDef | undefined {
    return this.windDefs.find((w) => w.x === x && w.y === y);
  }

  private getCarriedPackage(): PackageState | undefined {
    if (!this.carryingId) return undefined;
    return this.packages.find((p) => p.id === this.carryingId);
  }

  private getCarriedPackages(): PackageState[] {
    if (this.carryingIds.length === 0) return [];
    const idSet = new Set(this.carryingIds);
    return this.packages.filter((p) => idSet.has(p.id));
  }

  private syncCarriedPositions(x: number, y: number): void {
    for (const p of this.getCarriedPackages()) {
      p.x = x;
      p.y = y;
    }
  }

  private findNearestCharger(): { x: number; y: number } | null {
    let best: { x: number; y: number; dist: number } | null = null;
    for (let y = 0; y < this.level.height; y++) {
      for (let x = 0; x < this.level.width; x++) {
        if (this.tiles[y][x] === 'charger') {
          const dist = Math.abs(x - this.droneX) + Math.abs(y - this.droneY);
          if (!best || dist < best.dist) best = { x, y, dist };
        }
      }
    }
    return best ? { x: best.x, y: best.y } : null;
  }

  private revealAround(cx: number, cy: number, radius: number): void {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (this.inBounds(x, y)) {
          this.revealed.add(posKey(x, y));
        }
      }
    }
  }

  private pushGhostPoint(): void {
    this.ghostTrace.push({
      x: this.droneX,
      y: this.droneY,
      dir: this.droneDir,
      turn: this.turn,
      carrying: this.carryingIds.length > 0,
    });
  }

  private checkActionBudget(line: number): boolean {
    if (this.terminated) return false;
    if (this.steps >= this.maxActions) {
      this.terminated = true;
      this.limitHit = true;
      this.failureReason = `Przekroczono limit ${this.maxActions} akcji drona.`;
      this.failureHint =
        'Sprawdź warunek pętli while (czy dron zawsze robi krok w stronę celu?), albo zwiększ limit w trybie Sandbox.';
      this.failureConditionContext = `steps=${this.steps} (limit ${this.maxActions}), pos=(${this.droneX},${this.droneY})`;
      this.failureLine = line;
      this.pushEvent({
        type: 'incomplete',
        line,
        turn: this.turn,
        message: this.failureReason,
        hint: this.failureHint,
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
      return false;
    }
    return true;
  }

  /**
   * Advances timed gate countdowns and active skill cooldowns at the end of every action turn.
   * If a timed gate closes while the drone is directly on it, triggers a crash.
   */
  private tickTimedGates(line: number): void {
    if (this.solarCooldown > 0) this.solarCooldown--;
    if (this.gateTimers.size === 0 || this.terminated) return;
    const expired: string[] = [];

    for (const [key, remaining] of this.gateTimers.entries()) {
      const next = remaining - 1;
      if (next <= 0) {
        expired.push(key);
      } else {
        this.gateTimers.set(key, next);
      }
    }

    for (const key of expired) {
      this.gateTimers.delete(key);
      this.openGates.delete(key);
      const [gx, gy] = key.split(',').map(Number);

      // Reset switch linked to this gate so it can be re-activated
      for (const lk of this.level.links ?? []) {
        if (posKey(lk.gatePos.x, lk.gatePos.y) === key) {
          this.activatedSwitches.delete(posKey(lk.switchPos.x, lk.switchPos.y));
        }
      }

      if (this.droneX === gx && this.droneY === gy) {
        this.terminated = true;
        this.failureReason = 'Brama czasowa zamknęła się na dronie!';
        this.failureHint =
          'Sprawdź drone.gate_timer() lub skróć drogę od przełącznika S do bramy B.';
        this.failureConditionContext = `gate=(${gx},${gy}), timer=0`;
        this.failureLine = line;
        this.pushEvent({
          type: 'crash',
          line,
          turn: this.turn,
          fromX: this.droneX,
          fromY: this.droneY,
          toX: gx,
          toY: gy,
          message: this.failureReason,
          hint: this.failureHint,
          variables: this.captureVariables(),
          snapshot: this.getSnapshot(),
        });
        return;
      }

      this.pushEvent({
        type: 'gate_close',
        line,
        turn: this.turn,
        gatePos: { x: gx, y: gy },
        message: `Brama czasowa (${gx}, ${gy}) zamknęła się.`,
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
    }
  }

  private checkGoalState(): boolean {
    const onGoal = this.getTile(this.droneX, this.droneY) === 'goal';
    if (!onGoal) return false;

    if (this.totalScanZones > 0 && this.scannedZones.size < this.totalScanZones) {
      return false;
    }

    const needPackages = this.level.requireAllPackages ?? this.packages.length > 0;
    if (needPackages) {
      return (
        this.packages.every((p) => p.delivered && !p.damaged) && this.carryingIds.length === 0
      );
    }
    return true;
  }

  private maybeCompleteVictory(line: number): void {
    if (!this.terminated && this.checkGoalState()) {
      this.won = true;
      this.terminated = true;
      this.pushEvent({
        type: 'victory',
        line,
        turn: this.turn,
        message: 'Misja zakończona sukcesem! Wszystkie cele zostały spełnione.',
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
    }
  }

  private checkStandingLaserHazard(line: number): boolean {
    const laserHere = this.getLaserAt(this.droneX, this.droneY);
    if (laserHere && isLaserActiveAtTurn(laserHere, this.turn)) {
      this.terminated = true;
      this.failureReason = 'Dron pozostał w aktywnej wiązce lasera!';
      this.failureHint = 'Przeleć przez pole lasera bez zatrzymywania się w nim (nie wywołuj wait/turn na polu lasera).';
      this.failureConditionContext = `laser=${laserHere.id} aktywny w turze ${this.turn}`;
      this.failureLine = line;
      this.pushEvent({
        type: 'laser_hit',
        line,
        turn: this.turn,
        fromX: this.droneX,
        fromY: this.droneY,
        toX: this.droneX,
        toY: this.droneY,
        message: this.failureReason,
        hint: this.failureHint,
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
      return true;
    }
    return false;
  }

  private computeMoveEnergyCost(fromX: number, fromY: number, toX: number, toY: number): number {
    let cost = 1;
    const carriedList = this.getCarriedPackages();
    if (carriedList.some((p) => p.weight === 'heavy') && this.ecoLevel < 2) {
      cost += 1; // Heavy package doubles flight battery cost (mitigated by Eco-Brushless lvl 2+)
    }
    const windFrom = this.getWindAt(fromX, fromY);
    const windTo = this.getWindAt(toX, toY);
    if (windFrom?.mode === 'drain' || windTo?.mode === 'drain') {
      cost += 1; // Headwind / turbulence drain zone adds +1 battery cost
    }
    if (this.ecoLevel > 0) {
      const interval = Math.max(2, 5 - this.ecoLevel); // lvl1: every 4th, lvl2: every 3rd, lvl3: every 2nd move saves 1
      if ((this.movesMade + 1) % interval === 0) {
        cost = Math.max(0, cost - 1);
      }
    }
    return cost;
  }

  // --- SENSORS (0 turns, 0 battery — completely free reads!) ---

  private tileInRelativeDir(offset: number): { x: number; y: number } {
    const dir = ((((this.droneDir + offset) % 4) + 4) % 4) as Direction;
    const delta = DIR_DELTAS[dir];
    return { x: this.droneX + delta.dx, y: this.droneY + delta.dy };
  }

  private rawFrontClear(): boolean {
    const { x, y } = this.tileInRelativeDir(0);
    return !this.isBlocked(x, y);
  }

  private rawRightClear(): boolean {
    const { x, y } = this.tileInRelativeDir(1);
    return !this.isBlocked(x, y);
  }

  private rawLeftClear(): boolean {
    const { x, y } = this.tileInRelativeDir(-1);
    return !this.isBlocked(x, y);
  }

  private rawLaserAhead(): boolean {
    const { x, y } = this.tileInRelativeDir(0);
    const laser = this.getLaserAt(x, y);
    return laser ? isLaserActiveAtTurn(laser, this.turn) : false;
  }

  private findActiveFault(sensor: FaultSensorName): SensorFaultRule | undefined {
    if (this.faultRules.length === 0) return undefined;
    return this.faultRules.find(
      (r) =>
        r.sensor === sensor &&
        this.turn >= r.startTurn &&
        (this.turn - r.startTurn) % Math.max(1, r.everyNTurns) === 0
    );
  }

  private applyBooleanFault(
    sensor: Exclude<FaultSensorName, 'scan'>,
    rawValue: boolean,
    line: number
  ): boolean {
    const rule = this.findActiveFault(sensor);
    if (!rule) return rawValue;

    const key = `${this.turn}:${sensor}`;
    const readIdx = (this.sensorReadCounts.get(key) ?? 0) + 1;
    this.sensorReadCounts.set(key, readIdx);

    let glitched = rawValue;
    if (rule.kind === 'transient_false') glitched = false;
    else if (rule.kind === 'transient_true') glitched = true;
    else if (rule.kind === 'inverted_glitch') glitched = !rawValue;

    if (readIdx === 1) {
      if (glitched !== rawValue) {
        this.glitchedKeys.add(key);
        this.faultHits++;
        this.pushEvent({
          type: 'sensor_fault',
          line,
          turn: this.turn,
          sensorFault: {
            sensor,
            kind: rule.kind,
            rawValue: String(rawValue),
            reportedValue: String(glitched),
            turn: this.turn,
            mitigated: false,
          },
          message: `Awaria czujnika ${sensor}: zwrócono ${glitched} zamiast ${rawValue}. Powtórz odczyt w tej samej turze.`,
          hint: 'Kod defensywny: odczytaj czujnik dwukrotnie w tej samej turze (np. front_clear() and front_clear() albo głosowanie 2 z 3).',
          variables: this.captureVariables(),
          snapshot: this.getSnapshot(),
        });
      }
      return glitched;
    }

    if (rule.clearsOnRecheck !== false) {
      if (this.glitchedKeys.has(key)) {
        this.glitchedKeys.delete(key);
        this.faultMitigated++;
        this.pushEvent({
          type: 'sensor_fault',
          line,
          turn: this.turn,
          sensorFault: {
            sensor,
            kind: rule.kind,
            rawValue: String(rawValue),
            reportedValue: String(rawValue),
            turn: this.turn,
            mitigated: true,
          },
          message: `Weryfikacja czujnika ${sensor}: powtórny odczyt skorygowany do ${rawValue}.`,
          variables: this.captureVariables(),
          snapshot: this.getSnapshot(),
        });
      }
      return rawValue;
    }

    return glitched;
  }

  frontClear(line = 1): boolean {
    return this.applyBooleanFault('front_clear', this.rawFrontClear(), line);
  }

  rightClear(line = 1): boolean {
    return this.applyBooleanFault('right_clear', this.rawRightClear(), line);
  }

  leftClear(line = 1): boolean {
    return this.applyBooleanFault('left_clear', this.rawLeftClear(), line);
  }

  laserAhead(line = 1): boolean {
    return this.applyBooleanFault('laser_ahead', this.rawLaserAhead(), line);
  }

  atGoal(): boolean {
    return this.getTile(this.droneX, this.droneY) === 'goal';
  }

  onPackage(): boolean {
    return this.packages.some(
      (p) => !p.carried && !p.delivered && !p.damaged && p.x === this.droneX && p.y === this.droneY
    );
  }

  onDropzone(): boolean {
    return this.getTile(this.droneX, this.droneY) === 'dropzone';
  }

  onCharger(): boolean {
    return this.getTile(this.droneX, this.droneY) === 'charger';
  }

  onSwitch(): boolean {
    return this.getTile(this.droneX, this.droneY) === 'switch';
  }

  onScanZone(): boolean {
    const key = posKey(this.droneX, this.droneY);
    return this.getTile(this.droneX, this.droneY) === 'scanzone' && !this.scannedZones.has(key);
  }

  inWind(): boolean {
    return this.getWindAt(this.droneX, this.droneY) !== undefined;
  }

  isCarrying(): boolean {
    return this.carryingId !== null;
  }

  getPackageType(): PackageWeight | 'none' {
    const carried = this.getCarriedPackage();
    if (carried) return carried.weight;
    const onTile = this.packages.find(
      (p) => !p.carried && !p.delivered && !p.damaged && p.x === this.droneX && p.y === this.droneY
    );
    return onTile ? onTile.weight : 'none';
  }

  getBattery(): number {
    return this.battery;
  }

  getGateTimer(): number {
    // Returns minimum remaining turns among open timed gates (or 0 if none)
    let minVal = 0;
    for (const v of this.gateTimers.values()) {
      if (minVal === 0 || v < minVal) minVal = v;
    }
    return minVal;
  }

  getX(): number {
    return this.droneX;
  }

  getY(): number {
    return this.droneY;
  }

  getDirName(): string {
    return DIR_NAMES[this.droneDir];
  }

  // --- ACTIONS (each advances turn by 1 and emits animated SimEvent) ---

  move(line: number): void {
    if (!this.checkActionBudget(line)) return;

    const fromX = this.droneX;
    const fromY = this.droneY;
    const { x: toX, y: toY } = this.tileInRelativeDir(0);
    const moveCost = this.computeMoveEnergyCost(fromX, fromY, toX, toY);

    if (this.maxBattery !== null && this.battery < moveCost) {
      this.terminated = true;
      this.rthTriggered = true;
      const charger = this.findNearestCharger();
      this.failureReason =
        this.battery === 0
          ? 'Bateria 0% — uruchomiono lądowanie awaryjne (RTH).'
          : `Za mało baterii (${this.battery}) na ten ruch (koszt: ${moveCost}) — lądowanie awaryjne (RTH).`;
      this.failureHint = charger
        ? `Użyj drone.charge() na stacji ładowania C w punkcie (${charger.x}, ${charger.y}). Pamiętaj: ciężka paczka lub prąd powietrza zwiększa koszt lotu!`
        : 'Zoptymalizuj trasę, aby zużyć mniej baterii.';
      this.failureConditionContext = `battery=${this.battery}/${this.maxBattery}, moveCost=${moveCost}`;
      this.failureLine = line;
      this.pushEvent({
        type: 'battery_empty',
        line,
        turn: this.turn,
        fromX,
        fromY,
        toX: fromX,
        toY: fromY,
        message: this.failureReason,
        hint: this.failureHint,
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
      return;
    }

    if (this.isBlocked(toX, toY)) {
      this.terminated = true;
      const tile = this.getTile(toX, toY);
      const carried = this.getCarriedPackage();
      if (carried?.weight === 'fragile') {
        carried.damaged = true;
        this.failureReason = 'Kolizja zniszczyła delikatny ładunek (fragile)!';
        this.failureHint = 'Sprawdź front_clear() przed ruchem — delikatna paczka rozbija się przy każdym uderzeniu.';
      } else if (tile === 'gate') {
        this.failureReason = 'Kolizja z zamkniętą bramą energetyczną!';
        this.failureHint = 'Najpierw podleć do przełącznika S i wywołaj activate(), aby otworzyć bramę B.';
      } else if (tile === 'void') {
        this.failureReason = 'Dron wyleciał poza granicę sektora!';
        this.failureHint = 'Sprawdź czujnik front_clear() zanim ruszysz dalej.';
      } else {
        this.failureReason = `Kolizja ze ścianą na polu (${toX}, ${toY})!`;
        this.failureHint = 'Użyj front_clear(), turn_left() lub turn_right(), aby ominąć przeszkodę.';
      }
      this.failureConditionContext = `front_clear()=false, cel=(${toX},${toY}), tile=${tile}`;
      this.failureLine = line;
      this.pushEvent({
        type: carried?.weight === 'fragile' ? 'cargo_damaged' : 'crash',
        line,
        turn: this.turn,
        fromX,
        fromY,
        toX,
        toY,
        packageId: carried?.id,
        message: this.failureReason,
        hint: this.failureHint,
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
      return;
    }

    const laserTarget = this.getLaserAt(toX, toY);
    if (laserTarget && isLaserActiveAtTurn(laserTarget, this.turn)) {
      this.terminated = true;
      this.failureReason = `Dron wleciał w aktywną wiązkę lasera ${laserTarget.id}!`;
      this.failureHint = 'Przed każdym ruchem sprawdzaj warunek: if laser_ahead() -> wait(), inaczej -> move().';
      this.failureConditionContext = `laser_ahead()=true w turze ${this.turn} (cykl ${laserTarget.period})`;
      this.failureLine = line;
      this.pushEvent({
        type: 'laser_hit',
        line,
        turn: this.turn,
        fromX,
        fromY,
        toX,
        toY,
        message: this.failureReason,
        hint: this.failureHint,
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
      return;
    }

    // Risk-taking telemetry for Eco / Time-Attack:
    // 1. Crossing a laser tile right before it fires (warningNext)
    if (laserTarget && !isLaserActiveAtTurn(laserTarget, this.turn) && isLaserActiveAtTurn(laserTarget, this.turn + 1)) {
      this.riskEvents++;
    }
    // 2. Crossing a timed gate with <= 2 turns remaining
    const destKey = posKey(toX, toY);
    const gateRem = this.gateTimers.get(destKey);
    if (gateRem !== undefined && gateRem <= 2) {
      this.riskEvents++;
    }

    this.droneX = toX;
    this.droneY = toY;
    this.movesMade++;
    this.syncCarriedPositions(toX, toY);
    this.energyUsed += moveCost;
    if (this.maxBattery !== null) {
      this.battery = Math.max(0, this.battery - moveCost);
    }
    this.steps++;
    this.turn++;

    if (this.level.fogOfWar) {
      this.revealAround(this.droneX, this.droneY, 1);
    }

    this.pushGhostPoint();
    this.pushEvent({
      type: 'move',
      line,
      turn: this.turn,
      fromX,
      fromY,
      toX,
      toY,
      fromDir: this.droneDir,
      toDir: this.droneDir,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });

    // Apply 'push' wind gust if drone landed on a wind-push tile
    const windHere = this.getWindAt(this.droneX, this.droneY);
    if (windHere && windHere.mode === 'push' && !this.terminated) {
      const wd = DIR_DELTAS[windHere.dir];
      const pushX = this.droneX + wd.dx;
      const pushY = this.droneY + wd.dy;
      if (!this.isBlocked(pushX, pushY)) {
        const prevX = this.droneX;
        const prevY = this.droneY;
        const laserPush = this.getLaserAt(pushX, pushY);
        if (laserPush && isLaserActiveAtTurn(laserPush, this.turn)) {
          this.terminated = true;
          this.failureReason = `Prąd powietrza zepchnął drona w aktywny laser ${laserPush.id}!`;
          this.failureHint = 'Poczekaj przed polem wiatru, aż laser po stronie nawiewu zgaśnie.';
          this.failureConditionContext = `wind_push=(${pushX},${pushY}), laser=${laserPush.id}`;
          this.failureLine = line;
          this.pushEvent({
            type: 'laser_hit',
            line,
            turn: this.turn,
            fromX: prevX,
            fromY: prevY,
            toX: pushX,
            toY: pushY,
            message: this.failureReason,
            hint: this.failureHint,
            variables: this.captureVariables(),
            snapshot: this.getSnapshot(),
          });
          return;
        }
        this.droneX = pushX;
        this.droneY = pushY;
        this.riskEvents++;
        this.syncCarriedPositions(pushX, pushY);
        if (this.level.fogOfWar) {
          this.revealAround(this.droneX, this.droneY, 1);
        }
        this.pushGhostPoint();
        this.pushEvent({
          type: 'wind_push',
          line,
          turn: this.turn,
          fromX: prevX,
          fromY: prevY,
          toX: pushX,
          toY: pushY,
          message: `Prąd powietrza zepchnął drona na (${pushX}, ${pushY}).`,
          variables: this.captureVariables(),
          snapshot: this.getSnapshot(),
        });
      }
    }

    this.tickTimedGates(line);
    this.maybeCompleteVictory(line);
  }

  turnLeft(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    const fromDir = this.droneDir;
    const toDir = ((this.droneDir + 3) % 4) as Direction;
    this.droneDir = toDir;
    this.steps++;
    this.turn++;
    this.pushGhostPoint();

    this.pushEvent({
      type: 'turn',
      line,
      turn: this.turn,
      fromDir,
      toDir,
      fromX: this.droneX,
      fromY: this.droneY,
      toX: this.droneX,
      toY: this.droneY,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
  }

  turnRight(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    const fromDir = this.droneDir;
    const toDir = ((this.droneDir + 1) % 4) as Direction;
    this.droneDir = toDir;
    this.steps++;
    this.turn++;
    this.pushGhostPoint();

    this.pushEvent({
      type: 'turn',
      line,
      turn: this.turn,
      fromDir,
      toDir,
      fromX: this.droneX,
      fromY: this.droneY,
      toX: this.droneX,
      toY: this.droneY,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
  }

  getCargoCount(): number {
    return this.carryingIds.length;
  }

  pickup(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    if (this.carryingIds.length >= this.cargoCapacity) {
      this.log(
        line,
        this.cargoCapacity > 1
          ? `Uwaga: ładownia pełna (${this.carryingIds.length}/${this.cargoCapacity}) — zrzuć ładunek na D (drop).`
          : 'Uwaga: dron już przenosi ładunek — najpierw go odłóż (drop).'
      );
      return;
    }

    const pkg = this.packages.find(
      (p) => !p.carried && !p.delivered && !p.damaged && p.x === this.droneX && p.y === this.droneY
    );
    if (!pkg) {
      this.log(line, `Uwaga: brak paczki na polu (${this.droneX}, ${this.droneY}).`);
      return;
    }

    pkg.carried = true;
    this.carryingIds.push(pkg.id);
    this.carryingId = this.carryingIds[0] ?? null;
    this.droppedOutsideDropzone.delete(pkg.id);
    this.steps++;
    this.turn++;
    this.pushGhostPoint();

    const typeLabel =
      pkg.weight === 'heavy'
        ? ' [ciężki: 2× energia]'
        : pkg.weight === 'fragile'
        ? ' [delikatny: ostrożnie!]'
        : '';

    this.pushEvent({
      type: 'pickup',
      line,
      turn: this.turn,
      packageId: pkg.id,
      message: `Podniesiono ładunek #${pkg.id}${typeLabel}${
        this.cargoCapacity > 1 ? ` (ładownia ${this.carryingIds.length}/${this.cargoCapacity})` : ''
      }.`,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
  }

  drop(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    if (this.carryingIds.length === 0) {
      this.log(line, 'Uwaga: dron nie przenosi żadnej paczki.');
      return;
    }

    const isFarmSilo = this.level.id.startsWith('farm-');
    const onDropTile = this.getTile(this.droneX, this.droneY) === 'dropzone';
    const idsToDrop = onDropTile && (isFarmSilo || this.cargoCapacity > 1)
      ? [...this.carryingIds]
      : [this.carryingIds[this.carryingIds.length - 1]];

    const droppedPkgs: PackageState[] = [];
    for (const dropId of idsToDrop) {
      const idx = this.carryingIds.indexOf(dropId);
      if (idx >= 0) this.carryingIds.splice(idx, 1);
      const pkg = this.packages.find((p) => p.id === dropId);
      if (!pkg) continue;

      pkg.carried = false;
      pkg.x = this.droneX;
      pkg.y = this.droneY;

      const alreadyOccupied =
        !isFarmSilo &&
        this.packages.some(
          (other) =>
            other.id !== pkg.id &&
            other.delivered &&
            other.x === this.droneX &&
            other.y === this.droneY
        );
      const validDropzone = onDropTile && !alreadyOccupied;

      if (validDropzone) {
        pkg.delivered = true;
        this.droppedOutsideDropzone.delete(pkg.id);
        droppedPkgs.push(pkg);
      } else if (pkg.weight === 'fragile') {
        pkg.damaged = true;
        this.carryingId = this.carryingIds[0] ?? null;
        this.steps++;
        this.turn++;
        this.terminated = true;
        this.failureReason = `Delikatny ładunek #${pkg.id} został uszkodzony — zrzucono poza strefą D!`;
        this.failureHint =
          'Sprawdź on_dropzone() przed wywołaniem drop(). Delikatne ładunki wymagają miękkiej strefy D.';
        this.failureConditionContext = `on_dropzone()=false na (${this.droneX},${this.droneY})`;
        this.failureLine = line;
        this.pushEvent({
          type: 'cargo_damaged',
          line,
          turn: this.turn,
          packageId: pkg.id,
          message: this.failureReason,
          hint: this.failureHint,
          variables: this.captureVariables(),
          snapshot: this.getSnapshot(),
        });
        return;
      } else {
        this.droppedOutsideDropzone.add(pkg.id);
        droppedPkgs.push(pkg);
      }
    }

    this.carryingId = this.carryingIds[0] ?? null;
    this.steps++;
    this.turn++;
    this.pushGhostPoint();

    const firstPkg = droppedPkgs[0];
    const deliveredCount = droppedPkgs.filter((p) => p.delivered).length;
    const msg =
      deliveredCount > 1
        ? `Dostarczono ${deliveredCount} ładunki jednocześnie na silos/strefę D!`
        : firstPkg?.delivered
        ? `Dostarczono ładunek #${firstPkg.id} poprawnie na strefę zrzutu D!`
        : `Uwaga: odłożono ładunek #${firstPkg?.id ?? ''} POZA strefą zrzutu D (${this.droneX}, ${this.droneY}) — nie zaliczono dostawy!`;

    this.pushEvent({
      type: 'drop',
      line,
      turn: this.turn,
      packageId: firstPkg?.id,
      message: msg,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });

    this.tickTimedGates(line);
    this.maybeCompleteVictory(line);
  }

  // --- UNLOCKABLE ACTIVE SKILLS (Farma & Kontrakty) ---

  private ensureSkill(skill: DroneSkillId, name: string, cost: number, line: number): boolean {
    if (this.unlockedSkills.has(skill)) return true;
    this.log(
      line,
      `Umiejętność "${name}" jest zablokowana — odblokuj ją w trybie Farma & Kontrakty (sklep ulepszeń, koszt ${cost} pkt).`
    );
    return false;
  }

  turboMove(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (!this.ensureSkill('skill_turbo', 'Turbo-Przelot', 100, line)) return;

    const fromX = this.droneX;
    const fromY = this.droneY;
    const delta = DIR_DELTAS[this.droneDir];
    const midX = fromX + delta.dx;
    const midY = fromY + delta.dy;
    const toX = fromX + delta.dx * 2;
    const toY = fromY + delta.dy * 2;

    if (this.isBlocked(midX, midY) || this.isBlocked(toX, toY)) {
      this.log(line, 'Turbo-Przelot wymaga 2 wolnych pól przed dronem — wykonuję zwykły ruch.');
      this.move(line);
      return;
    }

    const laserMid = this.getLaserAt(midX, midY);
    const laserEnd = this.getLaserAt(toX, toY);
    if (
      (laserMid && isLaserActiveAtTurn(laserMid, this.turn)) ||
      (laserEnd && isLaserActiveAtTurn(laserEnd, this.turn))
    ) {
      this.terminated = true;
      this.failureReason = 'Dron wleciał na Turbo w aktywną wiązkę lasera!';
      this.failureHint = 'Sprawdź laser_ahead() przed wywołaniem turbo_move().';
      this.failureLine = line;
      this.pushEvent({
        type: 'laser_hit',
        line,
        turn: this.turn,
        fromX,
        fromY,
        toX,
        toY,
        message: this.failureReason,
        hint: this.failureHint,
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
      return;
    }

    const cost = this.ecoLevel >= 3 ? 0 : 1;
    if (this.maxBattery !== null && this.battery < cost) {
      this.move(line);
      return;
    }

    this.droneX = toX;
    this.droneY = toY;
    this.movesMade++;
    this.syncCarriedPositions(toX, toY);
    this.energyUsed += cost;
    if (this.maxBattery !== null) {
      this.battery = Math.max(0, this.battery - cost);
    }
    this.steps++;
    this.turn++;
    if (this.level.fogOfWar) {
      this.revealAround(midX, midY, 1);
      this.revealAround(toX, toY, 1);
    }
    this.pushGhostPoint();
    this.pushEvent({
      type: 'turbo_move',
      line,
      turn: this.turn,
      fromX,
      fromY,
      toX,
      toY,
      fromDir: this.droneDir,
      toDir: this.droneDir,
      message: `Turbo-Przelot: skok o 2 pola na (${toX}, ${toY}) za ${cost} baterii!`,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
    this.maybeCompleteVictory(line);
  }

  pulseScan(line: number): number {
    if (!this.checkActionBudget(line)) return 0;
    if (this.checkStandingLaserHazard(line)) return 0;
    if (!this.ensureSkill('skill_pulse', 'Skan / Nawadnianie 360°', 130, line)) return 0;

    if (this.level.fogOfWar) {
      this.revealAround(this.droneX, this.droneY, 2);
    }

    const targets: [number, number][] = [
      [this.droneX, this.droneY],
      [this.droneX + 1, this.droneY],
      [this.droneX - 1, this.droneY],
      [this.droneX, this.droneY + 1],
      [this.droneX, this.droneY - 1],
    ];
    let newlyScanned = 0;
    for (const [tx, ty] of targets) {
      if (!this.inBounds(tx, ty)) continue;
      const key = posKey(tx, ty);
      if (this.getTile(tx, ty) === 'scanzone' && !this.scannedZones.has(key)) {
        this.scannedZones.add(key);
        newlyScanned++;
      }
    }

    this.steps++;
    this.turn++;
    this.pushGhostPoint();
    this.pushEvent({
      type: 'pulse_scan',
      line,
      turn: this.turn,
      message:
        newlyScanned > 0
          ? `Skan 360°: objęto ${newlyScanned} sektor(y) (${this.scannedZones.size}/${this.totalScanZones})!`
          : 'Skan 360° wykonany (brak nowych sektorów Z w zasięgu).',
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
    this.maybeCompleteVictory(line);
    return newlyScanned;
  }

  magnetPull(line: number): boolean {
    if (!this.checkActionBudget(line)) return false;
    if (this.checkStandingLaserHazard(line)) return false;
    if (!this.ensureSkill('skill_magnet', 'Chwytak Magnetyczny', 160, line)) return false;

    if (this.carryingIds.length >= this.cargoCapacity) {
      this.log(line, `Ładownia pełna (${this.carryingIds.length}/${this.cargoCapacity}) — najpierw zrzuć ładunek na D.`);
      return false;
    }

    const { x: ax, y: ay } = this.tileInRelativeDir(0);
    const pkg =
      this.packages.find(
        (p) => !p.carried && !p.delivered && !p.damaged && p.x === ax && p.y === ay
      ) ??
      this.packages.find(
        (p) => !p.carried && !p.delivered && !p.damaged && p.x === this.droneX && p.y === this.droneY
      );

    if (!pkg) {
      this.log(line, `Chwytak Magnetyczny: brak paczki/plonu na polu (${ax}, ${ay}) ani pod dronem.`);
      return false;
    }

    pkg.carried = true;
    pkg.x = this.droneX;
    pkg.y = this.droneY;
    this.carryingIds.push(pkg.id);
    this.carryingId = this.carryingIds[0] ?? null;
    this.droppedOutsideDropzone.delete(pkg.id);
    this.steps++;
    this.turn++;
    this.pushGhostPoint();

    this.pushEvent({
      type: 'magnet_pull',
      line,
      turn: this.turn,
      packageId: pkg.id,
      message: `Chwytak Magnetyczny przyciągnął ładunek #${pkg.id} (ładownia ${this.carryingIds.length}/${this.cargoCapacity})!`,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
    return true;
  }

  solarCharge(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;
    if (!this.ensureSkill('skill_solar', 'Doładowanie Solarne', 200, line)) return;

    if (this.solarCooldown > 0) {
      this.log(line, `Panel solarny ładuje kondensator — gotowy za ${this.solarCooldown} tur.`);
      return;
    }

    const gain = 6;
    const cap = this.maxBattery ?? 100;
    this.battery = Math.min(cap, this.battery + gain);
    this.solarCooldown = 7; // decremented by 1 at end of this turn -> 6 full turns cooldown
    this.steps++;
    this.turn++;
    this.pushGhostPoint();

    this.pushEvent({
      type: 'solar_charge',
      line,
      turn: this.turn,
      message: `Doładowanie Solarne: +${gain} baterii (${this.battery}/${cap})!`,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
  }

  activate(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    const key = posKey(this.droneX, this.droneY);
    if (this.getTile(this.droneX, this.droneY) !== 'switch') {
      this.log(line, `Uwaga: na polu (${this.droneX}, ${this.droneY}) nie ma przełącznika S.`);
      return;
    }

    this.activatedSwitches.add(key);
    let openedGate: { x: number; y: number } | undefined;
    let timedDuration: number | undefined;
    for (const link of this.level.links ?? []) {
      if (link.switchPos.x === this.droneX && link.switchPos.y === this.droneY) {
        const gKey = posKey(link.gatePos.x, link.gatePos.y);
        this.openGates.add(gKey);
        openedGate = link.gatePos;
        if (link.duration && link.duration > 0) {
          this.gateTimers.set(gKey, link.duration + 1); // +1 so current turn tick leaves `duration` full turns
          timedDuration = link.duration;
        }
      }
    }

    this.steps++;
    this.turn++;

    const message = openedGate
      ? timedDuration
        ? `Przełącznik aktywowany — brama czasowa otwarta na ${timedDuration} tur!`
        : 'Przełącznik aktywowany — brama energetyczna otwarta!'
      : 'Przełącznik aktywowany.';

    this.pushEvent({
      type: 'activate',
      line,
      turn: this.turn,
      switchPos: { x: this.droneX, y: this.droneY },
      gatePos: openedGate,
      message,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
  }

  charge(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    if (this.getTile(this.droneX, this.droneY) !== 'charger') {
      this.log(line, 'Uwaga: brak stacji ładowania C na tym polu.');
      return;
    }

    this.battery = this.maxBattery ?? 100;
    this.steps++;
    this.turn++;

    this.pushEvent({
      type: 'charge',
      line,
      turn: this.turn,
      message: `Bateria naładowana do ${this.battery}/${this.maxBattery ?? 100}.`,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
  }

  wait(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    this.steps++;
    this.turn++;
    this.pushGhostPoint();

    this.pushEvent({
      type: 'wait',
      line,
      turn: this.turn,
      message: `Zawis 1 tury (tura #${this.turn}).`,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
    this.tickTimedGates(line);
  }

  scan(line: number): string {
    if (!this.checkActionBudget(line)) return 'void';
    if (this.checkStandingLaserHazard(line)) return 'laser';

    const pos = posKey(this.droneX, this.droneY);
    const scanRule = this.findActiveFault('scan');
    if (this.lastScanGlitchPosKey === pos) {
      // Defensive retry succeeded!
      this.lastScanGlitchPosKey = null;
      this.faultMitigated++;
      this.pushEvent({
        type: 'sensor_fault',
        line,
        turn: this.turn,
        sensorFault: {
          sensor: 'scan',
          kind: 'scan_delay',
          rawValue: 'ok',
          reportedValue: 'ok',
          turn: this.turn,
          mitigated: true,
        },
        message: 'Powtórne skanowanie powiodło się — zakłócenie skanera opanowane.',
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
    } else if (scanRule && scanRule.kind === 'scan_delay') {
      this.lastScanGlitchPosKey = pos;
      this.faultHits++;
      this.steps++;
      this.turn++;
      this.pushGhostPoint();
      this.pushEvent({
        type: 'sensor_fault',
        line,
        turn: this.turn,
        sensorFault: {
          sensor: 'scan',
          kind: 'scan_delay',
          rawValue: 'ok',
          reportedValue: 'noise',
          turn: this.turn,
          mitigated: false,
        },
        message: 'Opóźnienie skanera: otrzymano szum ("noise"). Powtórz drone.scan() na tym polu!',
        hint: 'Sprawdź wynik drone.scan() == "noise" lub użyj pętli while drone.on_scan_zone(): drone.scan().',
        variables: this.captureVariables(),
        snapshot: this.getSnapshot(),
      });
      this.tickTimedGates(line);
      return 'noise';
    } else {
      this.lastScanGlitchPosKey = null;
    }

    if (this.level.fogOfWar) {
      this.revealAround(this.droneX, this.droneY, 2);
    }

    let scannedMsg = '';
    const hereKey = posKey(this.droneX, this.droneY);
    if (this.getTile(this.droneX, this.droneY) === 'scanzone' && !this.scannedZones.has(hereKey)) {
      this.scannedZones.add(hereKey);
      scannedMsg = ` Zeskanowano strefę zwiadu (${this.scannedZones.size}/${this.totalScanZones})!`;
    }

    const { x, y } = this.tileInRelativeDir(0);
    const aheadKey = posKey(x, y);
    if (this.getTile(x, y) === 'scanzone' && !this.scannedZones.has(aheadKey) && !scannedMsg) {
      this.scannedZones.add(aheadKey);
      scannedMsg = ` Zeskanowano strefę zwiadu przed dronem (${this.scannedZones.size}/${this.totalScanZones})!`;
    }

    const tile = this.getTile(x, y);
    const laser = this.getLaserAt(x, y);
    const hasPkg = this.packages.some((p) => !p.carried && !p.delivered && !p.damaged && p.x === x && p.y === y);

    let result: string = tile;
    if (laser && isLaserActiveAtTurn(laser, this.turn)) result = 'laser';
    else if (hasPkg) result = 'package';

    this.steps++;
    this.turn++;

    this.pushEvent({
      type: 'scan',
      line,
      turn: this.turn,
      message: `Skaner: ${result}.${scannedMsg}`,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });

    this.tickTimedGates(line);
    this.maybeCompleteVictory(line);
    return result;
  }

  log(line: number, message: string): void {
    this.pushEvent({
      type: 'log',
      line,
      turn: this.turn,
      message,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
  }

  finalize(lastLine: number): void {
    if (this.terminated) return;
    if (this.checkGoalState()) {
      this.maybeCompleteVictory(lastLine);
      return;
    }

    const undelivered = this.packages.filter((p) => !p.delivered);
    const misplaced = undelivered.filter((p) => !p.carried && this.droppedOutsideDropzone.has(p.id));
    const unscanned = this.totalScanZones - this.scannedZones.size;
    const onGoal = this.getTile(this.droneX, this.droneY) === 'goal';

    if (onGoal && unscanned > 0) {
      this.failureReason = `Dron dotarł na lądowisko, ale pozostało ${unscanned} niezeskanowanych stref zwiadu (Z)!`;
      this.failureHint = 'Wywołaj drone.scan() na każdym oznaczonym polu Z przed lądowaniem na G.';
    } else if (onGoal && this.carryingId) {
      this.failureReason = `Dron nadal niesie ładunek #${this.carryingId} — odłóż go na strefie zrzutu D przed lądowaniem!`;
      this.failureHint = 'Podleć na pole D i wywołaj drop(), a dopiero potem leć na G.';
    } else if (onGoal && misplaced.length > 0) {
      this.failureReason = `Paczka #${misplaced[0].id} została odłożona POZA strefą zrzutu D (na polu ${misplaced[0].x}, ${misplaced[0].y})!`;
      this.failureHint = 'Sprawdź on_dropzone() zanim wywołasz drop(), aby paczka trafiła dokładnie na strefę D.';
    } else if (onGoal && undelivered.length > 0) {
      this.failureReason = `Dron dotarł na lądowisko, ale pozostało ${undelivered.length} niedostarczonych paczek!`;
      this.failureHint = 'Podnieś wszystkie paczki (pickup) i dostarcz je na strefy D (drop) zanim wylądujesz na G.';
    } else {
      this.failureReason = `Program zakończył działanie na polu (${this.droneX}, ${this.droneY}) przed dotarciem na lądowisko G.`;
      this.failureHint = 'Dodaj kolejne instrukcje ruchu lub użyj pętli while (!at_goal).';
    }

    this.failureConditionContext = `pos=(${this.droneX},${this.droneY}), at_goal=${onGoal}, paczki=${this.packages.length - undelivered.length}/${this.packages.length}`;
    this.failureLine = lastLine;
    this.terminated = true;
    this.pushEvent({
      type: 'incomplete',
      line: lastLine,
      turn: this.turn,
      message: this.failureReason,
      hint: this.failureHint,
      variables: this.captureVariables(),
      snapshot: this.getSnapshot(),
    });
  }
}
