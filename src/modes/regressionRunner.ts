import { getLevelById } from '../levels/campaign';
import {
  createDefaultSandboxLevel,
  decodeLevelFromHash,
  encodeLevelToHash,
  exportLevelJson,
  importLevelJson,
} from '../levels/customLevel';
import { executeProgram } from '../lang';
import { computeLineDiff, getBugHuntChallenge, REFERENCE_PYTHON_SOLUTIONS } from './catalog';
import { getFaultRulesForLevel } from './faults';
import { runAutograder } from './autograder';
import { getDefaultRivalScript, runDuelRace, runDuelRelay } from './duel';
import { actionsToCode, RCSession } from './rcRecorder';
import { computeEcoScore, getParGhostTrace } from './ecoScore';
import {
  computeFarmReward,
  computeUpgradeBonuses,
  createDefaultFarmState,
  generateFarmContract,
  purchaseSkill,
  purchaseUpgrade,
} from './farmUpgrades';

export interface RegressionTestCaseResult {
  name: string;
  category: 'Kampania' | 'Autograder' | 'Tryby v3' | 'Format';
  passed: boolean;
  detail: string;
  ms: number;
}

export interface RegressionSuiteReport {
  passed: number;
  total: number;
  durationMs: number;
  results: RegressionTestCaseResult[];
}

function runCheck(
  name: string,
  category: RegressionTestCaseResult['category'],
  fn: () => { ok: boolean; detail: string }
): RegressionTestCaseResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const { ok, detail } = fn();
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return { name, category, passed: ok, detail, ms: Math.max(0, Math.round((t1 - t0) * 10) / 10) };
  } catch (err) {
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const msg = err instanceof Error ? err.message : String(err);
    return { name, category, passed: false, detail: `Wyjątek: ${msg}`, ms: Math.max(0, Math.round((t1 - t0) * 10) / 10) };
  }
}

/**
 * Built-in fast regression suite callable from both UI ("Testy pakietu") and browser console (`window.dronLabRunTests()`).
 * Verifies key campaign missions, Autograder variants, all new v3 game modes, and challenge codec round-trips.
 */
export function runBuiltInRegressionSuite(): RegressionSuiteReport {
  const suiteStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const results: RegressionTestCaseResult[] = [];

  // 1. Key Campaign Missions Regression (1.3, 2.3, 3.2, 3.3, 4.1, 4.2, 5.1, 6.1-6.4)
  const keyCampaignIds = ['ch1-3', 'ch2-3', 'ch3-2', 'ch3-3', 'ch4-1', 'ch4-2', 'ch5-1', 'ch6-1', 'ch6-2', 'ch6-3', 'ch6-4'];
  for (const id of keyCampaignIds) {
    const lvl = getLevelById(id);
    results.push(
      runCheck(`Misja ${lvl.number}: ${lvl.title}`, 'Kampania', () => {
        const res = executeProgram('python', REFERENCE_PYTHON_SOLUTIONS[id], lvl);
        return {
          ok: res.success && res.starsEarned === 3,
          detail: res.success
            ? `OK (${res.stepsUsed} kroków, ${res.starsEarned}/3 gwiazdek)`
            : `Błąd: ${res.outcomeReason ?? 'nie ukończono'}`,
        };
      })
    );
  }

  // 2. Autograder: sensor code passes 5/5 on 3.2 & 6.4; hardcoded wait script fails shifted phase
  results.push(
    runCheck('Autograder 3.2: skrypt czujnikowy 5/5', 'Autograder', () => {
      const lvl = getLevelById('ch3-2');
      const report = runAutograder('python', REFERENCE_PYTHON_SOLUTIONS['ch3-2'], lvl);
      return {
        ok: report.passed === report.total && report.grade === '5.0',
        detail: `${report.passed}/${report.total} testów, ocena ${report.grade}`,
      };
    })
  );

  results.push(
    runCheck('Autograder 6.4: odrzuca kod z wpisanym na sztywno czekaniem', 'Autograder', () => {
      const lvl = getLevelById('ch6-4');
      // Hardcoded blind straight path without laser_ahead() fails shifted phase tests
      const naive = `while not drone.at_goal():\n    if drone.front_clear():\n        drone.move()\n    else:\n        drone.turn_right()\n`;
      const report = runAutograder('python', naive, lvl);
      return {
        ok: report.passed < report.total,
        detail: `Odrzucono prawidłowo (${report.passed}/${report.total} zaliczonych)`,
      };
    })
  );

  results.push(
    runCheck('Autograder 6.1: wariant ukryty ze skanowaniem i szumem', 'Autograder', () => {
      const lvl = getLevelById('ch6-1');
      const defensive = `while not drone.at_goal():\n    while drone.on_scan_zone():\n        drone.scan()\n    if drone.front_clear():\n        drone.move()\n    elif drone.right_clear():\n        drone.turn_right()\n    else:\n        drone.turn_left()\n`;
      const report = runAutograder('python', defensive, lvl);
      return {
        ok: report.passed === report.total,
        detail: `${report.passed}/${report.total} testów (w tym szum skanera)`,
      };
    })
  );

  // 3. Bug Hunt mode verification (broken starter fails + diff works)
  results.push(
    runCheck('Księga Błędów: zepsuty kod 4.1 i podgląd diff', 'Tryby v3', () => {
      const lvl = getLevelById('ch4-1');
      const challenge = getBugHuntChallenge(lvl, 'python');
      const brokenRes = executeProgram('python', challenge.brokenCode, lvl);
      const fixedCode = challenge.brokenCode.replace('drone.wait()', 'drone.charge()');
      const fixedRes = executeProgram('python', fixedCode, lvl);
      const diff = computeLineDiff(challenge.brokenCode, fixedCode);
      const hasAddDel = diff.some((d) => d.type === 'del') && diff.some((d) => d.type === 'add');
      return {
        ok: !brokenRes.success && fixedRes.success && hasAddDel,
        detail: `Zepsuty=${!brokenRes.success ? 'wykryty' : 'błąd'}, Naprawiony=${fixedRes.success ? 'OK' : 'błąd'}, Diff=${hasAddDel ? 'OK' : 'brak'}`,
      };
    })
  );

  // 4. Fault Injection mode verification (naive vs defensive double-check)
  results.push(
    runCheck('Awaria czujników: wykrywanie i mitygacja ponownym odczytem', 'Tryby v3', () => {
      const lvl = getLevelById('ch3-1');
      const rules = getFaultRulesForLevel(lvl, 'front_glitch');
      const defensiveCode = `def safe_front():
    a = drone.front_clear()
    b = drone.front_clear()
    return b

while not drone.at_goal():
    if safe_front():
        drone.move()
    elif drone.right_clear():
        drone.turn_right()
    else:
        drone.turn_left()
`;
      const res = executeProgram('python', defensiveCode, lvl, { faults: rules });
      const triggered = res.faultStats?.triggered ?? 0;
      const mitigated = res.faultStats?.mitigated ?? 0;
      return {
        ok: res.success && triggered > 0 && mitigated > 0,
        detail: `Wyzwolono: ${triggered}, Ominięto: ${mitigated}, Wynik: ${res.success ? 'OK' : 'błąd'}`,
      };
    })
  );

  // 5. Duel Race + Cooperative Relay verification
  results.push(
    runCheck('Pojedynek (Wyścig): Gracz vs Bot AI na misji 3.1', 'Tryby v3', () => {
      const lvl = getLevelById('ch3-1');
      const rival = getDefaultRivalScript(lvl, 'race');
      const res = runDuelRace('python', REFERENCE_PYTHON_SOLUTIONS['ch3-1'], rival, lvl);
      const hasRivalEvents = res.events.some((e) => e.actorId === 'rival') && res.events.some((e) => e.snapshot.rival);
      return {
        ok: res.success && res.duelReport?.winner === 'player' && hasRivalEvents,
        detail: res.duelReport?.summary ?? 'Brak raportu pojedynku',
      };
    })
  );

  results.push(
    runCheck('Sztafeta (Relay): Zwiadowca otwiera bramę B na 3.3 dla Drona B', 'Tryby v3', () => {
      const lvl = getLevelById('ch3-3');
      const scout = getDefaultRivalScript(lvl, 'relay');
      // Player Drone B only has to fly 6 tiles straight east through the already-open gate B!
      const playerRelayCode = `for i in range(6):\n    drone.move()\n`;
      const res = runDuelRelay('python', playerRelayCode, scout, lvl);
      return {
        ok: res.success && res.duelReport?.winner === 'coop_win',
        detail: res.duelReport?.summary ?? 'Brak raportu sztafety',
      };
    })
  );

  // 6. RC / Teach-by-Demo + Mid-Sim Override
  results.push(
    runCheck('RC / Nagrywanie: lot ręczny, kompresja pętli i przejęcie sterów', 'Tryby v3', () => {
      const lvl = getLevelById('ch1-1');
      const rc = new RCSession(lvl);
      rc.perform('move');
      rc.perform('move');
      const last = rc.perform('move');
      const generatedPy = actionsToCode(rc.getActions(), 'python');
      const replayRes = executeProgram('python', generatedPy, lvl);

      // Mid-sim override from turn 1 snapshot
      const midSnap = rc.getEvents()[0]?.snapshot;
      const overrideSession = new RCSession(lvl, midSnap, 1);
      overrideSession.perform('move');
      const overrideEnd = overrideSession.perform('move');
      const hasOverrideTag = overrideEnd.events.some((e) => e.overrideTurn === 1);

      return {
        ok: last.won && generatedPy.includes('range(3)') && replayRes.success && overrideEnd.won && hasOverrideTag,
        detail: `RC win=${last.won}, pętla range(3)=${generatedPy.includes('range(3)')}, przejęcie T1=${overrideEnd.won && hasOverrideTag}`,
      };
    })
  );

  // 7. Eco / Time-Attack scoring + 3D Ghost trace
  results.push(
    runCheck('Eco / Time-Attack: punktacja ryzyka (wiatr 6.1) i ślad ducha 3D', 'Tryby v3', () => {
      const lvl = getLevelById('ch6-1');
      const res = executeProgram('python', REFERENCE_PYTHON_SOLUTIONS['ch6-1'], lvl);
      const eco = computeEcoScore(res, lvl);
      const ghost = getParGhostTrace(lvl);
      return {
        ok: res.success && eco.total >= eco.targetScore && eco.riskBonus > 0 && ghost.length > 5,
        detail: `Wynik ${eco.total} pkt (ocena ${eco.grade}, bonus ryzyka +${eco.riskBonus}, duch ${ghost.length} kl.)`,
      };
    })
  );

  // 8. Challenge JSON & #level= hash round-trip with modeRules
  results.push(
    runCheck('Kodek wyzwań: JSON i hash #level= przenoszą modeRules', 'Format', () => {
      const custom = createDefaultSandboxLevel('Test Trybów v3');
      custom.modeRules = {
        defaultMode: 'fault',
        ecoTargetScore: 980,
        duelKind: 'relay',
        faults: getFaultRulesForLevel(custom, 'front_glitch'),
      };
      const json = exportLevelJson(custom);
      const fromJson = importLevelJson(json);
      const hash = encodeLevelToHash(custom);
      const fromHash = decodeLevelFromHash(hash);
      const ok =
        fromJson.ok &&
        fromHash.ok &&
        fromHash.level.modeRules?.defaultMode === 'fault' &&
        fromHash.level.modeRules?.ecoTargetScore === 980 &&
        fromHash.level.modeRules?.duelKind === 'relay' &&
        (fromHash.level.modeRules?.faults?.length ?? 0) === 1;
      return {
        ok,
        detail: ok ? `Hash ${hash.length} zn., modeRules zachowane` : 'Utracono reguły trybu podczas dekodowania',
      };
    })
  );

  // 9. Farm & Contracts + Upgrades & Active Skills verification
  results.push(
    runCheck('Farma & Kontrakty: Agro-Farma, sklep ulepszeń i umiejętności aktywne', 'Tryby v3', () => {
      const contract = generateFarmContract('harvest', 1);
      let state = { ...createDefaultFarmState(), credits: 900 };
      const u1 = purchaseUpgrade(state, 'cargo_bay');
      state = u1.state;
      const s1 = purchaseSkill(state, 'skill_turbo');
      state = s1.state;
      const s2 = purchaseSkill(state, 'skill_magnet');
      state = s2.state;
      const s3 = purchaseSkill(state, 'skill_solar');
      state = s3.state;
      const bonuses = computeUpgradeBonuses(state);
      const script = `
drone.move()
drone.water()
drone.move()
drone.harvest()
drone.move()
drone.water()
drone.magnet_pull()
drone.turn_right()
drone.turn_right()
drone.turbo_move()
drone.move()
drone.turn_left()
drone.move()
drone.solar_charge()
drone.turbo_move()
drone.drop()
drone.drop()
drone.turn_left()
drone.turbo_move()
drone.turbo_move()
drone.move()
`;
      const res = executeProgram('python', script, contract, { upgrades: bonuses });
      const reward = computeFarmReward('harvest', 1, 2, 2, res.stepsUsed, contract.stars.maxSteps, state);
      const ok =
        u1.ok &&
        s1.ok &&
        s2.ok &&
        s3.ok &&
        res.success &&
        reward.totalCredits >= 100 &&
        res.events.some((e) => e.type === 'turbo_move') &&
        res.events.some((e) => e.type === 'magnet_pull') &&
        res.events.some((e) => e.type === 'solar_charge');
      return {
        ok,
        detail: ok
          ? `Kontrakt OK (${res.stepsUsed} kr., +${reward.totalCredits} pkt, udźwig ${bonuses.cargoCapacity})`
          : `Błąd: ${res.outcomeReason ?? 'nie zaliczono kontraktu'}`,
      };
    })
  );

  const suiteEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const passed = results.filter((r) => r.passed).length;

  return {
    passed,
    total: results.length,
    durationMs: Math.max(0, Math.round((suiteEnd - suiteStart) * 10) / 10),
    results,
  };
}
