import {
  AutograderCaseDef,
  AutograderCaseResult,
  AutograderReport,
  ExecutionOptions,
  LanguageId,
  LevelDef,
} from '../types';
import { executeProgram } from '../lang';

/**
 * Generates a deterministic 5-case Autograder test suite (2 visible + 3 hidden) tailored to any level.
 * Respects custom level.modeRules.autograderCases if provided.
 */
export function buildAutograderSuite(level: LevelDef): AutograderCaseDef[] {
  if (level.modeRules?.autograderCases && level.modeRules.autograderCases.length > 0) {
    return level.modeRules.autograderCases;
  }

  const hasLasers = (level.lasers?.length ?? 0) > 0;
  const hasBattery = typeof level.maxBattery === 'number' && level.maxBattery > 0;
  const hasTimedGates = (level.links ?? []).some((lk) => (lk.duration ?? 0) > 0);
  const hasScanZones = level.grid.some((row) => row.includes('Z'));

  const cases: AutograderCaseDef[] = [
    {
      id: 'ag-base',
      label: 'Test 1: Bazowy scenariusz misji',
      hidden: false,
    },
    {
      id: 'ag-phase-1',
      label: hasLasers ? 'Test 2: Przesunięta faza laserów (+1)' : 'Test 2: Kontrola limitu kroków',
      hidden: false,
      laserPhaseShift: hasLasers ? 1 : undefined,
      maxStepsOverride: Math.max(level.stars.maxSteps + 12, 24),
    },
    {
      id: 'ag-hidden-phase',
      label: hasLasers
        ? 'Test 3 (ukryty): Odwrócona faza laserów (+2)'
        : hasTimedGates
        ? 'Test 3 (ukryty): Szybsza brama czasowa (-1 tura)'
        : 'Test 3 (ukryty): Wariant oszczędnościowy',
      hidden: true,
      laserPhaseShift: hasLasers ? 2 : undefined,
      gateDurationDelta: hasTimedGates ? -1 : undefined,
      maxStepsOverride: Math.max(level.stars.maxSteps + 8, 20),
    },
    {
      id: 'ag-hidden-energy',
      label: hasBattery
        ? 'Test 4 (ukryty): Zmniejszona pojemność ogniwa (-1)'
        : 'Test 4 (ukryty): Test pod limitem operacji',
      hidden: true,
      batteryDelta: hasBattery ? -1 : undefined,
      laserPhaseShift: hasLasers ? 1 : undefined,
      gateDurationDelta: hasTimedGates ? -1 : undefined,
    },
    {
      id: 'ag-hidden-stress',
      label: hasScanZones
        ? 'Test 5 (ukryty): Zakłócenie skanera w locie'
        : hasLasers
        ? 'Test 5 (ukryty): Przesunięcie faz (+3) + krótki budżet'
        : 'Test 5 (ukryty): Test stabilności i ścisłego limitu',
      hidden: true,
      laserPhaseShift: hasLasers ? 3 : undefined,
      maxStepsOverride: Math.max(level.stars.maxSteps + 6, 18),
      faults: hasScanZones
        ? [
            {
              id: 'ag-scan-glitch',
              sensor: 'scan',
              kind: 'scan_delay',
              startTurn: 0,
              everyNTurns: 2,
              clearsOnRecheck: true,
              description: 'Sporadyczny szum skanera w teście ukrytym.',
            },
          ]
        : undefined,
    },
  ];

  return cases;
}

export function applyAutograderCase(level: LevelDef, testCase: AutograderCaseDef): LevelDef {
  const lasers = level.lasers?.map((l, idx) => ({
    ...l,
    phase:
      testCase.laserPhaseShift !== undefined
        ? (((l.phase + testCase.laserPhaseShift + idx) % l.period) + l.period) % l.period
        : l.phase,
  }));

  const links = level.links?.map((lk) => ({
    ...lk,
    duration:
      lk.duration && testCase.gateDurationDelta
        ? Math.max(4, lk.duration + testCase.gateDurationDelta)
        : lk.duration,
  }));

  const maxBattery =
    level.maxBattery !== undefined && testCase.batteryDelta
      ? Math.max(4, level.maxBattery + testCase.batteryDelta)
      : level.maxBattery;

  const winds = testCase.extraWinds?.length
    ? [...(level.winds ?? []), ...testCase.extraWinds]
    : level.winds;

  return {
    ...level,
    lasers,
    links,
    maxBattery,
    winds,
  };
}

function computePolishGrade(scorePct: number): string {
  if (scorePct >= 100) return '5.0';
  if (scorePct >= 80) return '4.5';
  if (scorePct >= 60) return '4.0';
  if (scorePct >= 40) return '3.0';
  return '2.0';
}

/**
 * Runs a single user script across all visible and hidden Autograder test cases.
 * Uses bounded VM limits per case so the entire exam suite finishes well under ~50 ms.
 */
export function runAutograder(
  lang: LanguageId,
  code: string,
  level: LevelDef,
  opts: ExecutionOptions = {}
): AutograderReport {
  const suite = buildAutograderSuite(level);
  const perCaseMaxOps = Math.min(opts.maxOps ?? 15000, 18000);
  const baseMaxActions = Math.min(opts.maxActions ?? 320, 320);

  const results: AutograderCaseResult[] = suite.map((tc) => {
    const levelVariant = applyAutograderCase(level, tc);
    const maxActions = tc.maxStepsOverride
      ? Math.min(baseMaxActions, Math.max(tc.maxStepsOverride, level.stars.maxSteps + 6))
      : baseMaxActions;

    const runResult = executeProgram(lang, code, levelVariant, {
      ...opts,
      variant: 0,
      maxOps: perCaseMaxOps,
      maxActions,
      faults: tc.faults ?? opts.faults,
    });

    const stepCapOk = !tc.maxStepsOverride || runResult.stepsUsed <= tc.maxStepsOverride;
    const success = runResult.success && stepCapOk;
    let reason = 'Zaliczony';
    if (!runResult.success) {
      reason = runResult.outcomeReason ?? runResult.error?.message ?? 'Nie ukończono wariantu.';
    } else if (!stepCapOk && tc.maxStepsOverride) {
      reason = `Przekroczono budżet kroków (${runResult.stepsUsed}/${tc.maxStepsOverride}).`;
    }

    return {
      id: tc.id,
      label: tc.label,
      hidden: Boolean(tc.hidden),
      success,
      stepsUsed: runResult.stepsUsed,
      energyUsed: runResult.energyUsed,
      reason,
      levelVariant,
      runResult: success ? runResult : { ...runResult, success: false, outcomeReason: reason },
    };
  });

  const passed = results.filter((r) => r.success).length;
  const total = results.length;
  const scorePct = total > 0 ? Math.round((passed / total) * 100) : 0;

  return {
    passed,
    total,
    scorePct,
    grade: computePolishGrade(scorePct),
    cases: results,
  };
}
