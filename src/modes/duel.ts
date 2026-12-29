import {
  DuelKind,
  DuelReport,
  ExecutionOptions,
  InitialWorldPatch,
  LanguageId,
  LevelDef,
  RivalDroneSnapshot,
  RunResult,
  SimEvent,
  WorldSnapshot,
} from '../types';
import { DroneSimulator } from '../engine/simulator';
import { executeProgram, parseProgram } from '../lang';
import { DroneVM } from '../lang/vm';
import { REFERENCE_PYTHON_SOLUTIONS } from './catalog';

const GENERIC_FALLBACK_BOT = `while not drone.at_goal():
    if drone.on_scan_zone():
        drone.scan()
    if drone.on_charger() and drone.battery() < 8:
        drone.charge()
    if drone.on_package() and not drone.carrying():
        drone.pickup()
    if drone.on_dropzone() and drone.carrying():
        drone.drop()
    while drone.laser_ahead():
        drone.wait()
    if drone.front_clear():
        drone.move()
    elif drone.right_clear():
        drone.turn_right()
    else:
        drone.turn_left()
`;

const RELAY_SCOUT_SCRIPTS: Record<string, string> = {
  'ch3-3': `# Zwiadowca A: leci górnym korytarzem i otwiera bramę B
def safe_move(n):
    for i in range(n):
        while drone.laser_ahead():
            drone.wait()
        drone.move()

drone.turn_left()
safe_move(2)
drone.turn_right()
safe_move(5)
drone.activate()
`,
  'ch4-2': `# Zwiadowca A: aktywuje przełącznik S otwierający bramę B
drone.turn_left()
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.move()
drone.activate()
`,
  'ch5-1': `# Zwiadowca A: bada początek labiryntu i odsłania mgłę
for i in range(10):
    if drone.right_clear():
        drone.turn_right()
        drone.move()
    elif drone.front_clear():
        drone.move()
    elif drone.left_clear():
        drone.turn_left()
        drone.move()
    else:
        drone.turn_right()
        drone.turn_right()
`,
  'ch6-1': `# Zwiadowca A: skanuje pierwszą strefę Z i przeciera szlak
drone.move()
drone.scan()
drone.move()
drone.move()
drone.move()
drone.scan()
`,
  'ch6-2': `# Zwiadowca A: otwiera bramę czasową S dla drona transportowego B
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.activate()
`,
};

export function getDefaultRivalScript(level: LevelDef, kind: DuelKind): string {
  if (level.modeRules?.rivalScript) {
    return level.modeRules.rivalScript;
  }

  if (kind === 'relay') {
    if (RELAY_SCOUT_SCRIPTS[level.id]) {
      return RELAY_SCOUT_SCRIPTS[level.id];
    }
    return `# Zwiadowca A: szybki zwiad przed startem drona B
drone.scan()
if drone.front_clear():
    drone.move()
    drone.scan()
`;
  }

  // Race mode: competent bot slightly conservative (+1 wait at start so optimal player wins)
  const ref = REFERENCE_PYTHON_SOLUTIONS[level.id];
  if (ref) {
    return `# Bot Rywal (tryb wyścigu)\ndrone.wait()\n${ref}`;
  }
  return `# Bot Rywal (tryb wyścigu)\ndrone.wait()\n${GENERIC_FALLBACK_BOT}`;
}

function makeRivalSnapshot(snap: WorldSnapshot, finished: boolean, crashed: boolean): RivalDroneSnapshot {
  return {
    x: snap.droneX,
    y: snap.droneY,
    dir: snap.droneDir,
    carryingId: snap.carryingId,
    steps: snap.steps,
    finished,
    crashed,
  };
}

function isCrashEvent(ev: SimEvent): boolean {
  return (
    ev.type === 'crash' ||
    ev.type === 'laser_hit' ||
    ev.type === 'battery_empty' ||
    ev.type === 'cargo_damaged'
  );
}

/**
 * Runs Player vs Rival simultaneously on the same level, interleaving turn-by-turn events
 * and embedding the Rival drone's live snapshot on every SimEvent for synchronized 3D rendering.
 */
export function runDuelRace(
  playerLang: LanguageId,
  playerCode: string,
  rivalCode: string,
  level: LevelDef,
  opts: ExecutionOptions = {},
  rivalLang: LanguageId = 'python'
): RunResult {
  const safeOpts: ExecutionOptions = {
    ...opts,
    maxActions: Math.min(opts.maxActions ?? 320, 320),
    maxOps: Math.min(opts.maxOps ?? 18000, 20000),
  };

  const playerRes = executeProgram(playerLang, playerCode, level, { ...safeOpts, actorId: 'player' });
  const rivalRes = executeProgram(rivalLang, rivalCode, level, { ...safeOpts, actorId: 'rival' });

  const initialSnap = new DroneSimulator(level).getSnapshot();
  let curPlayerSnap: WorldSnapshot = initialSnap;
  let curRivalSnap: RivalDroneSnapshot = {
    x: level.start.x,
    y: level.start.y,
    dir: level.start.dir,
    carryingId: null,
    steps: 0,
    finished: false,
    crashed: false,
  };

  const mergedEvents: SimEvent[] = [];
  let pi = 0;
  let ri = 0;
  const pEvents = playerRes.events;
  const rEvents = rivalRes.events;

  while (pi < pEvents.length || ri < rEvents.length) {
    const pe = pi < pEvents.length ? pEvents[pi] : null;
    const re = ri < rEvents.length ? rEvents[ri] : null;

    const takePlayer = pe !== null && (re === null || pe.turn <= re.turn);
    if (takePlayer && pe) {
      curPlayerSnap = pe.snapshot;
      mergedEvents.push({
        ...pe,
        actorId: 'player',
        snapshot: {
          ...curPlayerSnap,
          rival: { ...curRivalSnap },
        },
      });
      pi++;
    } else if (re) {
      curRivalSnap = makeRivalSnapshot(re.snapshot, re.type === 'victory', isCrashEvent(re));
      mergedEvents.push({
        ...re,
        actorId: 'rival',
        snapshot: {
          ...curPlayerSnap,
          rival: { ...curRivalSnap },
        },
      });
      ri++;
    }
  }

  let winner: DuelReport['winner'] = 'tie';
  if (playerRes.success && !rivalRes.success) {
    winner = 'player';
  } else if (!playerRes.success && rivalRes.success) {
    winner = 'rival';
  } else if (playerRes.success && rivalRes.success) {
    if (playerRes.stepsUsed < rivalRes.stepsUsed) winner = 'player';
    else if (playerRes.stepsUsed > rivalRes.stepsUsed) winner = 'rival';
    else if (playerRes.energyUsed < rivalRes.energyUsed) winner = 'player';
    else if (playerRes.energyUsed > rivalRes.energyUsed) winner = 'rival';
    else winner = 'tie';
  } else {
    winner = 'tie';
  }

  const summary =
    winner === 'player'
      ? `Wygrana! Gracz (${playerRes.stepsUsed} kroków) pokonał Rywala (${rivalRes.success ? `${rivalRes.stepsUsed} kroków` : 'nie ukończył'}).`
      : winner === 'rival'
      ? `Rywal szybszy (${rivalRes.stepsUsed} kroków vs ${playerRes.success ? `${playerRes.stepsUsed} kroków` : 'błąd gracza'}).`
      : playerRes.success
      ? `Remis! Oba drony dotarły w ${playerRes.stepsUsed} krokach.`
      : 'Żaden dron nie ukończył trasy.';

  const duelReport: DuelReport = {
    kind: 'race',
    winner,
    playerSuccess: playerRes.success,
    rivalSuccess: rivalRes.success,
    playerSteps: playerRes.stepsUsed,
    rivalSteps: rivalRes.stepsUsed,
    playerEnergy: playerRes.energyUsed,
    rivalEnergy: rivalRes.energyUsed,
    summary,
  };

  const finalSnapshot: WorldSnapshot = {
    ...playerRes.finalSnapshot,
    rival: { ...curRivalSnap },
  };

  const wonDuel = playerRes.success && (winner === 'player' || winner === 'tie');

  return {
    ...playerRes,
    success: wonDuel,
    events: mergedEvents,
    finalSnapshot,
    duelReport,
    outcomeReason: summary,
  };
}

interface ScoutPhaseResult {
  events: SimEvent[];
  worldPatch: InitialWorldPatch;
  finalRival: RivalDroneSnapshot;
  stepsUsed: number;
  energyUsed: number;
  endTurn: number;
  crashed: boolean;
}

function executeRelayScout(
  scoutLang: LanguageId,
  scoutCode: string,
  level: LevelDef,
  opts: ExecutionOptions
): ScoutPhaseResult {
  const sim = new DroneSimulator(level, {
    maxActions: Math.min(opts.maxActions ?? 220, 220),
    actorId: 'rival',
  });

  let crashed = false;
  try {
    const ast = parseProgram(scoutLang, scoutCode);
    const vm = new DroneVM(sim, {
      maxOps: Math.min(opts.maxOps ?? 15000, 15000),
      maxCallDepth: opts.maxCallDepth ?? 48,
    });
    vm.run(ast);
  } catch {
    crashed = true;
  }

  // Filter out trailing 'incomplete' event because Scout's goal is recon/switches, not reaching G
  const rawEvents = sim.getEvents().filter((e) => e.type !== 'incomplete');
  if (rawEvents.some(isCrashEvent)) crashed = true;
  const endSnap = sim.getSnapshot();
  const finalRival = makeRivalSnapshot(endSnap, sim.hasWon, crashed);

  return {
    events: rawEvents,
    worldPatch: sim.getWorldPatch(),
    finalRival,
    stepsUsed: sim.stepsCount,
    energyUsed: sim.totalEnergyUsed,
    endTurn: endSnap.turn,
    crashed,
  };
}

/**
 * Cooperative Relay (Sztafeta):
 * Phase 1: Scout drone (actorId='rival') reveals fog, scans Z zones, or opens gates S->B.
 * Phase 2: Player drone (actorId='player') launches with the shared worldPatch already applied.
 */
export function runDuelRelay(
  playerLang: LanguageId,
  playerCode: string,
  scoutCode: string,
  level: LevelDef,
  opts: ExecutionOptions = {},
  scoutLang: LanguageId = 'python'
): RunResult {
  const scout = executeRelayScout(scoutLang, scoutCode, level, opts);
  const playerRes = executeProgram(playerLang, playerCode, level, {
    ...opts,
    initialWorldPatch: scout.worldPatch,
    actorId: 'player',
  });

  const combinedEvents: SimEvent[] = [];

  // Phase 1 events: Rival moves & mutates shared world while Player waits at start pad
  for (const se of scout.events) {
    const rivalPose = makeRivalSnapshot(se.snapshot, se.type === 'victory', isCrashEvent(se));
    combinedEvents.push({
      ...se,
      actorId: 'rival',
      snapshot: {
        ...se.snapshot,
        droneX: level.start.x,
        droneY: level.start.y,
        droneDir: level.start.dir,
        carryingId: null,
        rival: rivalPose,
      },
    });
  }

  // Phase 2 events: Player runs with inherited worldPatch while Scout remains parked at its end tile
  const turnOffset = scout.endTurn;
  for (const pe of playerRes.events) {
    combinedEvents.push({
      ...pe,
      actorId: 'player',
      turn: pe.turn + turnOffset,
      snapshot: {
        ...pe.snapshot,
        turn: pe.snapshot.turn + turnOffset,
        rival: { ...scout.finalRival },
      },
    });
  }

  const coopSuccess = playerRes.success;
  const openedCount = scout.worldPatch.openGates?.length ?? 0;
  const scannedCount = scout.worldPatch.scannedZones?.length ?? 0;
  const summary = coopSuccess
    ? `Sztafeta zaliczona! Zwiadowca (${scout.stepsUsed} kr., bramy: ${openedCount}, skany: ${scannedCount}) + Dron B (${playerRes.stepsUsed} kr.).`
    : `Sztafeta nieukończona: Zwiadowca wykonał ${scout.stepsUsed} kroków, ale Dron B nie ukończył misji (${playerRes.outcomeReason ?? 'błąd'}).`;

  const duelReport: DuelReport = {
    kind: 'relay',
    winner: coopSuccess ? 'coop_win' : 'coop_fail',
    playerSuccess: playerRes.success,
    rivalSuccess: !scout.crashed,
    playerSteps: playerRes.stepsUsed,
    rivalSteps: scout.stepsUsed,
    playerEnergy: playerRes.energyUsed,
    rivalEnergy: scout.energyUsed,
    summary,
  };

  return {
    ...playerRes,
    success: coopSuccess,
    events: combinedEvents,
    finalSnapshot: {
      ...playerRes.finalSnapshot,
      turn: playerRes.finalSnapshot.turn + turnOffset,
      rival: { ...scout.finalRival },
    },
    duelReport,
    outcomeReason: summary,
  };
}
