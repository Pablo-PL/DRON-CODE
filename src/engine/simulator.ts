import {
  Direction,
  LaserDef,
  LaserState,
  LevelDef,
  PackageState,
  SimEvent,
  TileType,
  WorldSnapshot,
} from '../types';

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
    default:
      return 'floor';
  }
}

export function isLaserActiveAtTurn(laser: LaserDef, turn: number): boolean {
  const mod = (((turn - laser.phase) % laser.period) + laser.period) % laser.period;
  return mod < laser.activeDuration;
}

export class DroneSimulator {
  readonly level: LevelDef;
  private tiles: TileType[][];
  private droneX: number;
  private droneY: number;
  private droneDir: Direction;
  private battery: number;
  private maxBattery: number | null;
  private carryingId: string | null = null;
  private turn = 0;
  private steps = 0;
  private packages: PackageState[];
  private laserDefs: LaserDef[];
  private activatedSwitches = new Set<string>();
  private openGates = new Set<string>();
  private revealed = new Set<string>();
  private events: SimEvent[] = [];
  private terminated = false;
  private won = false;
  private failureReason: string | null = null;
  private failureLine = 1;
  private readonly maxActions = 400;

  constructor(level: LevelDef) {
    this.level = level;
    this.tiles = level.grid.map((row) => Array.from(row).map(charToTile));
    this.droneX = level.start.x;
    this.droneY = level.start.y;
    this.droneDir = level.start.dir;
    this.maxBattery = level.maxBattery ?? null;
    this.battery = level.maxBattery ?? 100;
    this.packages = (level.packages ?? []).map((p) => ({
      ...p,
      carried: false,
      delivered: false,
    }));
    this.laserDefs = level.lasers ?? [];

    if (level.fogOfWar) {
      this.revealAround(this.droneX, this.droneY, 1);
    }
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

  get failLine(): number {
    return this.failureLine;
  }

  get stepsCount(): number {
    return this.steps;
  }

  getEvents(): SimEvent[] {
    return this.events;
  }

  private getLaserStates(): LaserState[] {
    return this.laserDefs.map((l) => ({
      ...l,
      active: isLaserActiveAtTurn(l, this.turn),
      warningNext: !isLaserActiveAtTurn(l, this.turn) && isLaserActiveAtTurn(l, this.turn + 1),
    }));
  }

  getSnapshot(): WorldSnapshot {
    return {
      droneX: this.droneX,
      droneY: this.droneY,
      droneDir: this.droneDir,
      battery: this.battery,
      maxBattery: this.maxBattery,
      carryingId: this.carryingId,
      turn: this.turn,
      steps: this.steps,
      packages: this.packages.map((p) => ({ ...p })),
      lasers: this.getLaserStates(),
      activatedSwitches: Array.from(this.activatedSwitches),
      openGates: Array.from(this.openGates),
      revealed: Array.from(this.revealed),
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

  private checkActionBudget(line: number): boolean {
    if (this.terminated) return false;
    if (this.steps >= this.maxActions) {
      this.terminated = true;
      this.failureReason = `Przekroczono limit ${this.maxActions} akcji drona. Sprawdź warunki pętli!`;
      this.failureLine = line;
      this.events.push({
        type: 'incomplete',
        line,
        message: this.failureReason,
        snapshot: this.getSnapshot(),
      });
      return false;
    }
    return true;
  }

  private checkGoalState(): boolean {
    const onGoal = this.getTile(this.droneX, this.droneY) === 'goal';
    if (!onGoal) return false;
    const needPackages =
      this.level.requireAllPackages ?? this.packages.length > 0;
    if (needPackages) {
      return this.packages.every((p) => p.delivered) && this.carryingId === null;
    }
    return true;
  }

  private maybeCompleteVictory(line: number): void {
    if (!this.terminated && this.checkGoalState()) {
      this.won = true;
      this.terminated = true;
      this.events.push({
        type: 'victory',
        line,
        message: 'Misja zakończona sukcesem! Dron osiągnął cel.',
        snapshot: this.getSnapshot(),
      });
    }
  }

  private checkStandingLaserHazard(line: number): boolean {
    const laserHere = this.getLaserAt(this.droneX, this.droneY);
    if (laserHere && isLaserActiveAtTurn(laserHere, this.turn)) {
      this.terminated = true;
      this.failureReason = 'Dron pozostał w aktywnej wiązce lasera!';
      this.failureLine = line;
      this.events.push({
        type: 'laser_hit',
        line,
        fromX: this.droneX,
        fromY: this.droneY,
        toX: this.droneX,
        toY: this.droneY,
        message: this.failureReason,
        snapshot: this.getSnapshot(),
      });
      return true;
    }
    return false;
  }

  // --- SENSORS (do not advance turn) ---

  private tileInRelativeDir(offset: number): { x: number; y: number } {
    const dir = (((this.droneDir + offset) % 4) + 4) % 4 as Direction;
    const delta = DIR_DELTAS[dir];
    return { x: this.droneX + delta.dx, y: this.droneY + delta.dy };
  }

  frontClear(): boolean {
    const { x, y } = this.tileInRelativeDir(0);
    return !this.isBlocked(x, y);
  }

  rightClear(): boolean {
    const { x, y } = this.tileInRelativeDir(1);
    return !this.isBlocked(x, y);
  }

  leftClear(): boolean {
    const { x, y } = this.tileInRelativeDir(-1);
    return !this.isBlocked(x, y);
  }

  laserAhead(): boolean {
    const { x, y } = this.tileInRelativeDir(0);
    const laser = this.getLaserAt(x, y);
    return laser ? isLaserActiveAtTurn(laser, this.turn) : false;
  }

  atGoal(): boolean {
    return this.getTile(this.droneX, this.droneY) === 'goal';
  }

  onPackage(): boolean {
    return this.packages.some(
      (p) => !p.carried && !p.delivered && p.x === this.droneX && p.y === this.droneY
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

  isCarrying(): boolean {
    return this.carryingId !== null;
  }

  getBattery(): number {
    return this.battery;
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

  // --- ACTIONS (advance turn & emit animated events) ---

  move(line: number): void {
    if (!this.checkActionBudget(line)) return;

    if (this.maxBattery !== null && this.battery <= 0) {
      this.terminated = true;
      this.failureReason = 'Rozładowana bateria! Użyj stacji ładowania (charge).';
      this.failureLine = line;
      this.events.push({
        type: 'battery_empty',
        line,
        message: this.failureReason,
        snapshot: this.getSnapshot(),
      });
      return;
    }

    const fromX = this.droneX;
    const fromY = this.droneY;
    const { x: toX, y: toY } = this.tileInRelativeDir(0);

    if (this.isBlocked(toX, toY)) {
      this.terminated = true;
      const tile = this.getTile(toX, toY);
      this.failureReason =
        tile === 'gate'
          ? 'Kolizja z zamkniętą bramą energetyczną! Najpierw aktywuj przełącznik.'
          : tile === 'void'
          ? 'Dron wyleciał poza granicę sektora!'
          : 'Kolizja ze ścianą!';
      this.failureLine = line;
      this.events.push({
        type: 'crash',
        line,
        fromX,
        fromY,
        toX,
        toY,
        message: this.failureReason,
        snapshot: this.getSnapshot(),
      });
      return;
    }

    const laserTarget = this.getLaserAt(toX, toY);
    if (laserTarget && isLaserActiveAtTurn(laserTarget, this.turn)) {
      this.terminated = true;
      this.failureReason = 'Dron wleciał w aktywną wiązkę lasera! Użyj laser_ahead() i wait().';
      this.failureLine = line;
      this.events.push({
        type: 'laser_hit',
        line,
        fromX,
        fromY,
        toX,
        toY,
        message: this.failureReason,
        snapshot: this.getSnapshot(),
      });
      return;
    }

    this.droneX = toX;
    this.droneY = toY;
    if (this.carryingId) {
      const pkg = this.packages.find((p) => p.id === this.carryingId);
      if (pkg) {
        pkg.x = toX;
        pkg.y = toY;
      }
    }
    if (this.maxBattery !== null) {
      this.battery = Math.max(0, this.battery - 1);
    }
    this.steps++;
    this.turn++;

    if (this.level.fogOfWar) {
      this.revealAround(this.droneX, this.droneY, 1);
    }

    this.events.push({
      type: 'move',
      line,
      fromX,
      fromY,
      toX,
      toY,
      fromDir: this.droneDir,
      toDir: this.droneDir,
      snapshot: this.getSnapshot(),
    });

    this.maybeCompleteVictory(line);
  }

  turnLeft(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    const fromDir = this.droneDir;
    const toDir = (((this.droneDir + 3) % 4) as Direction);
    this.droneDir = toDir;
    this.steps++;
    this.turn++;

    this.events.push({
      type: 'turn',
      line,
      fromDir,
      toDir,
      fromX: this.droneX,
      fromY: this.droneY,
      toX: this.droneX,
      toY: this.droneY,
      snapshot: this.getSnapshot(),
    });
  }

  turnRight(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    const fromDir = this.droneDir;
    const toDir = (((this.droneDir + 1) % 4) as Direction);
    this.droneDir = toDir;
    this.steps++;
    this.turn++;

    this.events.push({
      type: 'turn',
      line,
      fromDir,
      toDir,
      fromX: this.droneX,
      fromY: this.droneY,
      toX: this.droneX,
      toY: this.droneY,
      snapshot: this.getSnapshot(),
    });
  }

  pickup(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    if (this.carryingId) {
      this.log(line, 'Uwaga: dron już przenosi ładunek.');
      return;
    }

    const pkg = this.packages.find(
      (p) => !p.carried && !p.delivered && p.x === this.droneX && p.y === this.droneY
    );
    if (!pkg) {
      this.log(line, 'Uwaga: brak paczki na tym polu.');
      return;
    }

    pkg.carried = true;
    this.carryingId = pkg.id;
    this.steps++;
    this.turn++;

    this.events.push({
      type: 'pickup',
      line,
      packageId: pkg.id,
      message: `Podniesiono ładunek #${pkg.id}.`,
      snapshot: this.getSnapshot(),
    });
  }

  drop(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    if (!this.carryingId) {
      this.log(line, 'Uwaga: dron nie przenosi żadnej paczki.');
      return;
    }

    const pkg = this.packages.find((p) => p.id === this.carryingId);
    this.carryingId = null;
    if (pkg) {
      pkg.carried = false;
      pkg.x = this.droneX;
      pkg.y = this.droneY;
      const alreadyOccupied = this.packages.some(
        (other) => other.id !== pkg.id && other.delivered && other.x === this.droneX && other.y === this.droneY
      );
      if (this.getTile(this.droneX, this.droneY) === 'dropzone' && !alreadyOccupied) {
        pkg.delivered = true;
      }
    }

    this.steps++;
    this.turn++;

    this.events.push({
      type: 'drop',
      line,
      packageId: pkg?.id,
      message: pkg?.delivered
        ? `Dostarczono ładunek #${pkg.id} do strefy zrzutu!`
        : `Odłożono ładunek #${pkg?.id ?? ''}.`,
      snapshot: this.getSnapshot(),
    });

    this.maybeCompleteVictory(line);
  }

  activate(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    const key = posKey(this.droneX, this.droneY);
    if (this.getTile(this.droneX, this.droneY) !== 'switch') {
      this.log(line, 'Uwaga: na tym polu nie ma przełącznika.');
      return;
    }

    this.activatedSwitches.add(key);
    let openedGate: { x: number; y: number } | undefined;
    for (const link of this.level.links ?? []) {
      if (link.switchPos.x === this.droneX && link.switchPos.y === this.droneY) {
        this.openGates.add(posKey(link.gatePos.x, link.gatePos.y));
        openedGate = link.gatePos;
      }
    }

    this.steps++;
    this.turn++;

    this.events.push({
      type: 'activate',
      line,
      switchPos: { x: this.droneX, y: this.droneY },
      gatePos: openedGate,
      message: openedGate ? 'Przełącznik aktywowany — brama energetyczna otwarta!' : 'Przełącznik aktywowany.',
      snapshot: this.getSnapshot(),
    });
  }

  charge(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    if (this.getTile(this.droneX, this.droneY) !== 'charger') {
      this.log(line, 'Uwaga: brak stacji ładowania na tym polu.');
      return;
    }

    this.battery = this.maxBattery ?? 100;
    this.steps++;
    this.turn++;

    this.events.push({
      type: 'charge',
      line,
      message: `Bateria naładowana do ${this.battery}/${this.maxBattery ?? 100}.`,
      snapshot: this.getSnapshot(),
    });
  }

  wait(line: number): void {
    if (!this.checkActionBudget(line)) return;
    if (this.checkStandingLaserHazard(line)) return;

    this.steps++;
    this.turn++;

    this.events.push({
      type: 'wait',
      line,
      message: `Zawis 1 tury (tura #${this.turn}).`,
      snapshot: this.getSnapshot(),
    });
  }

  scan(line: number): string {
    if (!this.checkActionBudget(line)) return 'void';
    if (this.checkStandingLaserHazard(line)) return 'laser';

    if (this.level.fogOfWar) {
      this.revealAround(this.droneX, this.droneY, 2);
    }

    const { x, y } = this.tileInRelativeDir(0);
    const tile = this.getTile(x, y);
    const laser = this.getLaserAt(x, y);
    const hasPkg = this.packages.some((p) => !p.carried && !p.delivered && p.x === x && p.y === y);

    let result: string = tile;
    if (laser && isLaserActiveAtTurn(laser, this.turn)) result = 'laser';
    else if (hasPkg) result = 'package';

    this.steps++;
    this.turn++;

    this.events.push({
      type: 'scan',
      line,
      message: `Skaner przed dronem: ${result}`,
      snapshot: this.getSnapshot(),
    });

    return result;
  }

  log(line: number, message: string): void {
    this.events.push({
      type: 'log',
      line,
      message,
      snapshot: this.getSnapshot(),
    });
  }

  finalize(lastLine: number): void {
    if (this.terminated) return;
    if (this.checkGoalState()) {
      this.maybeCompleteVictory(lastLine);
      return;
    }

    const undelivered = this.packages.filter((p) => !p.delivered).length;
    const onGoal = this.getTile(this.droneX, this.droneY) === 'goal';
    if (onGoal && undelivered > 0) {
      this.failureReason = `Dron dotarł na lądowisko, ale pozostało ${undelivered} niedostarczonych paczek!`;
    } else if (onGoal && this.carryingId) {
      this.failureReason = 'Odłóż paczkę w strefie zrzutu przed zakończeniem misji!';
    } else {
      this.failureReason = 'Program zakończył działanie przed dotarciem na lądowisko (cel).';
    }
    this.failureLine = lastLine;
    this.terminated = true;
    this.events.push({
      type: 'incomplete',
      line: lastLine,
      message: this.failureReason,
      snapshot: this.getSnapshot(),
    });
  }
}
