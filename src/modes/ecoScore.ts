import { EcoScoreBreakdown, GhostStep, LevelDef, RunResult } from '../types';
import { executeProgram } from '../lang';
import { REFERENCE_PYTHON_SOLUTIONS } from './catalog';

const parGhostCache = new Map<string, GhostStep[]>();

/**
 * Computes Eco / Time-Attack score combining turn efficiency, energy economy,
 * and aerodynamic/precision risk bonuses (wind boosts, warningNext laser transits, tight timed gates).
 */
export function computeEcoScore(result: RunResult, level: LevelDef): EcoScoreBreakdown {
  const targetScore = level.modeRules?.ecoTargetScore ?? 850;
  if (!result.success) {
    return {
      total: 0,
      stepScore: 0,
      energyScore: 0,
      riskBonus: 0,
      targetScore,
      grade: 'C',
      beatTarget: false,
    };
  }

  const parSteps = Math.max(3, level.stars.maxSteps);
  const stepScore = Math.round(Math.max(120, 500 + (parSteps - result.stepsUsed) * 25));
  const energyScore = Math.round(Math.max(100, 400 + (parSteps - result.energyUsed) * 20));
  const riskBonus = (result.finalSnapshot.riskEvents ?? 0) * 45;
  const total = stepScore + energyScore + riskBonus;

  let grade: EcoScoreBreakdown['grade'] = 'C';
  if (total >= targetScore + 120) grade = 'S';
  else if (total >= targetScore) grade = 'A';
  else if (total >= targetScore - 150) grade = 'B';

  return {
    total,
    stepScore,
    energyScore,
    riskBonus,
    targetScore,
    grade,
    beatTarget: total >= targetScore,
  };
}

/**
 * Returns a cached reference Ghost trace so Eco / Time-Attack ALWAYS displays a visible
 * 3D Ghost pacer to race against, even before the player records their own bestGhost.
 */
export function getParGhostTrace(level: LevelDef): GhostStep[] {
  const cached = parGhostCache.get(level.id);
  if (cached) return cached;

  const refCode = REFERENCE_PYTHON_SOLUTIONS[level.id];
  if (!refCode) return [];

  const res = executeProgram('python', refCode, level, { maxActions: 320, maxOps: 15000 });
  if (res.success && res.ghostTrace.length > 0) {
    parGhostCache.set(level.id, res.ghostTrace);
    return res.ghostTrace;
  }
  return [];
}
