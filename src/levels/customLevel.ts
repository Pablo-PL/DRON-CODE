import {
  AutograderCaseDef,
  Direction,
  DuelKind,
  FaultKind,
  FaultSensorName,
  GameModeId,
  LaserDef,
  LevelDef,
  ModeRulesDef,
  PackageDef,
  SensorFaultRule,
  SwitchGateLink,
  WindZoneDef,
} from '../types';

export const DEFAULT_CUSTOM_STARTER: LevelDef['starterCode'] = {
  python: `# Tryb Sandbox / Własna misja\n# Testuj skrypty z podglądem (x, y, dir)\nwhile not drone.at_goal():\n    if drone.on_scan_zone():\n        drone.scan()\n    if drone.front_clear():\n        drone.move()\n    else:\n        drone.turn_right()\n`,
  c: `// Tryb Sandbox / Własna misja\nint main() {\n    while (!at_goal()) {\n        if (on_scan_zone()) {\n            drone_scan();\n        }\n        if (front_clear()) {\n            drone_move();\n        } else {\n            drone_turn_right();\n        }\n    }\n    return 0;\n}\n`,
  java: `// Tryb Sandbox / Własna misja\npublic class Mission {\n    public static void main(String[] args) {\n        while (!drone.atGoal()) {\n            if (drone.onScanZone()) {\n                drone.scan();\n            }\n            if (drone.frontClear()) {\n                drone.move();\n            } else {\n                drone.turnRight();\n            }\n        }\n    }\n}\n`,
  javascript: `// Tryb Sandbox / Własna misja\nwhile (!drone.atGoal()) {\n  if (drone.onScanZone()) {\n    drone.scan();\n  }\n  if (drone.frontClear()) {\n    drone.move();\n  } else {\n    drone.turnRight();\n  }\n}\n`,
};

export function createDefaultSandboxLevel(title = 'Sandbox — Własna Misja'): LevelDef {
  return {
    id: `custom-${Date.now().toString(36)}`,
    chapter: 0,
    chapterTitle: 'Sandbox i Edytor',
    number: 'SBX',
    title,
    subtitle: 'Swobodne testowanie algorytmów i własnych układów mapy',
    briefing:
      'Tryb Sandbox: edytuj układ planszy w Kreatorze, sprawdzaj współrzędne (x, y, dir), testuj czujniki, wiatr, bramy czasowe i udostępniaj misję linkiem lub plikiem JSON.',
    hint: 'Możesz użyć dowolnych komend drona. Jeśli skrypt osiągnie limit kroków/operacji, możesz go zwiększyć w trybie Sandbox.',
    width: 9,
    height: 7,
    start: { x: 1, y: 1, dir: 1 },
    grid: [
      '#########',
      '#.......#',
      '#.##.##.#',
      '#.......#',
      '#.##.##.#',
      '#......G#',
      '#########',
    ],
    packages: [],
    lasers: [],
    links: [],
    winds: [],
    maxBattery: undefined,
    fogOfWar: false,
    requireAllPackages: false,
    isCustom: true,
    stars: { maxSteps: 30, maxLines: 20 },
    starterCode: { ...DEFAULT_CUSTOM_STARTER },
  };
}

const VALID_MODES = new Set<GameModeId>([
  'campaign',
  'bughunt',
  'fault',
  'autograder',
  'duel',
  'rc',
  'eco',
]);
const VALID_FAULT_SENSORS = new Set<FaultSensorName>([
  'front_clear',
  'right_clear',
  'left_clear',
  'laser_ahead',
  'scan',
]);
const VALID_FAULT_KINDS = new Set<FaultKind>([
  'transient_false',
  'transient_true',
  'inverted_glitch',
  'scan_delay',
]);

function sanitizeFaultRules(raw: unknown): SensorFaultRule[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: SensorFaultRule[] = [];
  for (let i = 0; i < raw.length && out.length < 12; i++) {
    const r = raw[i] as Partial<SensorFaultRule> | null;
    if (!r || typeof r !== 'object') continue;
    const sensor = VALID_FAULT_SENSORS.has(r.sensor as FaultSensorName)
      ? (r.sensor as FaultSensorName)
      : 'front_clear';
    const kind = VALID_FAULT_KINDS.has(r.kind as FaultKind)
      ? (r.kind as FaultKind)
      : 'transient_false';
    out.push({
      id: String(r.id || `flt-${i + 1}`),
      sensor,
      kind,
      startTurn: Math.max(0, Math.min(50, Math.trunc(Number(r.startTurn) || 0))),
      everyNTurns: Math.max(1, Math.min(20, Math.trunc(Number(r.everyNTurns) || 2))),
      clearsOnRecheck: r.clearsOnRecheck !== false,
      description: String(r.description || `Zakłócenie ${sensor}`),
    });
  }
  return out.length ? out : undefined;
}

function sanitizeModeRules(raw: unknown): ModeRulesDef | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const rules: ModeRulesDef = {};
  if (typeof obj.defaultMode === 'string' && VALID_MODES.has(obj.defaultMode as GameModeId)) {
    rules.defaultMode = obj.defaultMode as GameModeId;
  }
  if (typeof obj.bugHuntTitle === 'string' && obj.bugHuntTitle.trim()) {
    rules.bugHuntTitle = obj.bugHuntTitle.trim().slice(0, 80);
  }
  if (typeof obj.bugHuntHint === 'string' && obj.bugHuntHint.trim()) {
    rules.bugHuntHint = obj.bugHuntHint.trim().slice(0, 260);
  }
  if (obj.bugHuntCode && typeof obj.bugHuntCode === 'object') {
    const bhc = obj.bugHuntCode as Record<string, unknown>;
    const cleanCode: ModeRulesDef['bugHuntCode'] = {};
    for (const k of ['python', 'c', 'java', 'javascript'] as const) {
      if (typeof bhc[k] === 'string' && bhc[k].trim()) {
        cleanCode[k] = bhc[k].slice(0, 4000);
      }
    }
    if (Object.keys(cleanCode).length > 0) rules.bugHuntCode = cleanCode;
  }
  const faults = sanitizeFaultRules(obj.faults);
  if (faults) rules.faults = faults;

  if (Array.isArray(obj.autograderCases)) {
    const cases: AutograderCaseDef[] = [];
    for (let i = 0; i < obj.autograderCases.length && cases.length < 10; i++) {
      const c = obj.autograderCases[i] as Partial<AutograderCaseDef> | null;
      if (!c || typeof c !== 'object') continue;
      cases.push({
        id: String(c.id || `case-${i + 1}`),
        label: String(c.label || `Test #${i + 1}`).slice(0, 64),
        hidden: Boolean(c.hidden),
        laserPhaseShift: typeof c.laserPhaseShift === 'number' ? Math.trunc(c.laserPhaseShift) : undefined,
        batteryDelta: typeof c.batteryDelta === 'number' ? Math.trunc(c.batteryDelta) : undefined,
        gateDurationDelta: typeof c.gateDurationDelta === 'number' ? Math.trunc(c.gateDurationDelta) : undefined,
        extraWinds: Array.isArray(c.extraWinds)
          ? c.extraWinds.map((w) => ({
              x: Math.trunc(Number(w.x) || 1),
              y: Math.trunc(Number(w.y) || 1),
              dir: ((((Math.trunc(Number(w.dir) || 0) % 4) + 4) % 4) as Direction),
              mode: w.mode === 'drain' ? 'drain' : 'push',
            }))
          : undefined,
        faults: sanitizeFaultRules(c.faults),
        maxStepsOverride: typeof c.maxStepsOverride === 'number' ? Math.max(4, Math.trunc(c.maxStepsOverride)) : undefined,
      });
    }
    if (cases.length > 0) rules.autograderCases = cases;
  }

  if (obj.duelKind === 'race' || obj.duelKind === 'relay') {
    rules.duelKind = obj.duelKind as DuelKind;
  }
  if (typeof obj.rivalScript === 'string' && obj.rivalScript.trim()) {
    rules.rivalScript = obj.rivalScript.slice(0, 4000);
  }
  if (typeof obj.ecoTargetScore === 'number' && obj.ecoTargetScore > 0) {
    rules.ecoTargetScore = Math.max(100, Math.min(2000, Math.trunc(obj.ecoTargetScore)));
  }

  return Object.keys(rules).length > 0 ? rules : undefined;
}

interface CompactLevelPayload {
  v: 2 | 3;
  title: string;
  briefing?: string;
  width: number;
  height: number;
  start: { x: number; y: number; dir: Direction };
  grid: string[];
  packages?: PackageDef[];
  lasers?: LaserDef[];
  links?: SwitchGateLink[];
  winds?: WindZoneDef[];
  maxBattery?: number;
  fogOfWar?: boolean;
  requireAllPackages?: boolean;
  maxSteps?: number;
  maxLines?: number;
  modeRules?: ModeRulesDef;
}

export function validateLevelDef(raw: unknown): { ok: true; level: LevelDef } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Dane misji muszą być obiektem JSON.' };
  }
  const obj = raw as Record<string, unknown>;
  const grid = obj.grid;
  if (!Array.isArray(grid) || grid.length < 3 || grid.length > 15) {
    return { ok: false, error: 'Siatka (grid) musi mieć od 3 do 15 wierszy.' };
  }
  const strGrid = grid.map((row) => String(row));
  const width = strGrid[0].length;
  const height = strGrid.length;
  if (width < 3 || width > 15) {
    return { ok: false, error: 'Szerokość siatki musi wynosić od 3 do 15 kolumn.' };
  }
  if (strGrid.some((row) => row.length !== width)) {
    return { ok: false, error: 'Wszystkie wiersze siatki muszą mieć tę samą długość.' };
  }

  const startObj = obj.start as { x?: unknown; y?: unknown; dir?: unknown } | undefined;
  const sx = typeof startObj?.x === 'number' ? Math.trunc(startObj.x) : 1;
  const sy = typeof startObj?.y === 'number' ? Math.trunc(startObj.y) : 1;
  const sdir = (typeof startObj?.dir === 'number' ? ((Math.trunc(startObj.dir) % 4) + 4) % 4 : 1) as Direction;
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) {
    return { ok: false, error: 'Pozycja startowa drona leży poza siatką.' };
  }

  const packages: PackageDef[] = Array.isArray(obj.packages)
    ? (obj.packages as PackageDef[]).map((p, i) => ({
        id: String(p.id || String.fromCharCode(65 + i)),
        x: Math.trunc(Number(p.x) || 1),
        y: Math.trunc(Number(p.y) || 1),
        color: p.color === 'cyan' ? 'cyan' : 'amber',
        weight: p.weight === 'heavy' || p.weight === 'fragile' ? p.weight : 'standard',
      }))
    : [];

  const lasers: LaserDef[] = Array.isArray(obj.lasers)
    ? (obj.lasers as LaserDef[]).map((l, i) => ({
        id: String(l.id || `L${i + 1}`),
        x: Math.trunc(Number(l.x) || 1),
        y: Math.trunc(Number(l.y) || 1),
        axis: l.axis === 'h' ? 'h' : 'v',
        period: Math.max(2, Math.min(12, Math.trunc(Number(l.period) || 3))),
        activeDuration: Math.max(1, Math.min(11, Math.trunc(Number(l.activeDuration) || 1))),
        phase: Math.max(0, Math.min(11, Math.trunc(Number(l.phase) || 0))),
      }))
    : [];

  const links: SwitchGateLink[] = Array.isArray(obj.links)
    ? (obj.links as SwitchGateLink[])
        .filter((lk) => lk && lk.switchPos && lk.gatePos)
        .map((lk) => ({
          switchPos: { x: Math.trunc(Number(lk.switchPos.x) || 0), y: Math.trunc(Number(lk.switchPos.y) || 0) },
          gatePos: { x: Math.trunc(Number(lk.gatePos.x) || 0), y: Math.trunc(Number(lk.gatePos.y) || 0) },
          duration:
            typeof lk.duration === 'number' && lk.duration > 0
              ? Math.max(2, Math.min(30, Math.trunc(lk.duration)))
              : undefined,
        }))
    : [];

  const winds: WindZoneDef[] = Array.isArray(obj.winds)
    ? (obj.winds as WindZoneDef[]).map((w) => ({
        x: Math.trunc(Number(w.x) || 1),
        y: Math.trunc(Number(w.y) || 1),
        dir: ((((Math.trunc(Number(w.dir) || 0) % 4) + 4) % 4) as Direction),
        mode: w.mode === 'drain' ? 'drain' : 'push',
      }))
    : [];

  const maxBattery =
    typeof obj.maxBattery === 'number' && obj.maxBattery > 0
      ? Math.max(3, Math.min(99, Math.trunc(obj.maxBattery)))
      : undefined;

  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 64) : 'Własna misja';
  const briefing =
    typeof obj.briefing === 'string' && obj.briefing.trim()
      ? obj.briefing.trim().slice(0, 320)
      : 'Własny scenariusz utworzony w edytorze DronLab.';

  const starsObj = obj.stars as { maxSteps?: unknown; maxLines?: unknown } | undefined;
  const maxSteps =
    typeof starsObj?.maxSteps === 'number'
      ? Math.max(4, Math.trunc(starsObj.maxSteps))
      : typeof obj.maxSteps === 'number'
      ? Math.max(4, Math.trunc(obj.maxSteps))
      : width * height;
  const maxLines =
    typeof starsObj?.maxLines === 'number'
      ? Math.max(2, Math.trunc(starsObj.maxLines))
      : typeof obj.maxLines === 'number'
      ? Math.max(2, Math.trunc(obj.maxLines))
      : 20;

  const modeRules = sanitizeModeRules(obj.modeRules);

  const level: LevelDef = {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `custom-${Date.now().toString(36)}`,
    chapter: 0,
    chapterTitle: 'Sandbox i Edytor',
    number: 'SBX',
    title,
    subtitle: 'Scenariusz własny (Edytor / Sandbox)',
    briefing,
    hint: 'Użyj edytora lub osi czasu, aby analizować trasę drona krok po kroku.',
    width,
    height,
    start: { x: sx, y: sy, dir: sdir },
    grid: strGrid,
    packages,
    lasers,
    links,
    winds,
    maxBattery,
    fogOfWar: Boolean(obj.fogOfWar),
    requireAllPackages: Boolean(obj.requireAllPackages ?? packages.length > 0),
    isCustom: true,
    modeRules,
    stars: { maxSteps, maxLines },
    starterCode:
      obj.starterCode && typeof obj.starterCode === 'object'
        ? { ...DEFAULT_CUSTOM_STARTER, ...(obj.starterCode as Partial<LevelDef['starterCode']>) }
        : { ...DEFAULT_CUSTOM_STARTER },
  };

  return { ok: true, level };
}

function toCompactPayload(level: LevelDef): CompactLevelPayload {
  return {
    v: level.modeRules ? 3 : 2,
    title: level.title,
    briefing: level.briefing,
    width: level.width,
    height: level.height,
    start: level.start,
    grid: level.grid,
    packages: level.packages?.length ? level.packages : undefined,
    lasers: level.lasers?.length ? level.lasers : undefined,
    links: level.links?.length ? level.links : undefined,
    winds: level.winds?.length ? level.winds : undefined,
    maxBattery: level.maxBattery,
    fogOfWar: level.fogOfWar || undefined,
    requireAllPackages: level.requireAllPackages || undefined,
    maxSteps: level.stars.maxSteps,
    maxLines: level.stars.maxLines,
    modeRules: level.modeRules,
  };
}

export function exportLevelJson(level: LevelDef): string {
  return JSON.stringify(toCompactPayload(level), null, 2);
}

export function importLevelJson(json: string): { ok: true; level: LevelDef } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(json);
    return validateLevelDef(parsed);
  } catch {
    return { ok: false, error: 'Niepoprawny format JSON.' };
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/** Encodes a custom level into a compact shareable URL hash (`#level=...`). */
export function encodeLevelToHash(level: LevelDef): string {
  const json = JSON.stringify(toCompactPayload(level));
  const bytes = new TextEncoder().encode(json);
  return `#level=${bytesToBase64Url(bytes)}`;
}

/** Decodes a `#level=...` hash (or raw Base64URL share code) back into a validated LevelDef. */
export function decodeLevelFromHash(
  hashOrCode: string
): { ok: true; level: LevelDef } | { ok: false; error: string } {
  const clean = hashOrCode.trim().replace(/^#?level=/i, '');
  if (!clean) {
    return { ok: false, error: 'Pusty kod udostępnionej misji.' };
  }
  try {
    const bytes = base64UrlToBytes(clean);
    const json = new TextDecoder().decode(bytes);
    return importLevelJson(json);
  } catch {
    return { ok: false, error: 'Nie udało się zdekodować linku/kodu misji.' };
  }
}
