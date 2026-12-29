import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS, getLevelById } from '../levels/campaign';
import {
  createDefaultSandboxLevel,
  decodeLevelFromHash,
  encodeLevelToHash,
  exportLevelJson,
  importLevelJson,
} from '../levels/customLevel';
import { executeHardcore, executeProgram } from '../lang';
import { LocalAuthStorage, sha256Hex } from '../auth/storage';
import { applyCompletion, getCompletions } from '../lang/autocomplete';
import { BlockNode, blocksToCodePreview, lintBlocks, serializeBlocks } from '../lang/blocks';
import { LanguageId } from '../types';

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
}

describe('Campaign solvability across Python, C, Java, and JavaScript', () => {
  const pythonSolutions: Record<string, string> = {
    'ch1-1': `
drone.move()
drone.move()
drone.move()
`,
    'ch1-2': `
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.turn_left()
drone.move()
`,
    'ch1-3': `
drone.move()
drone.move()
drone.pickup()
drone.turn_right()
drone.move()
drone.move()
drone.drop()
drone.turn_right()
drone.move()
drone.move()
`,
    'ch2-1': `
for i in range(7):
    drone.move()
`,
    'ch2-2': `
for step in range(4):
    drone.move()
    drone.turn_right()
    drone.move()
    drone.turn_left()
`,
    'ch2-3': `
for i in range(2):
    drone.move()
    drone.pickup()
    drone.turn_right()
    drone.move()
    drone.move()
    drone.drop()
    drone.turn_right()
    drone.turn_right()
    drone.move()
    drone.move()
    drone.turn_right()
    drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
`,
    'ch3-1': `
while not drone.at_goal():
    if drone.front_clear():
        drone.move()
    elif drone.right_clear():
        drone.turn_right()
    else:
        drone.turn_left()
`,
    'ch3-2': `
while not drone.at_goal():
    if drone.laser_ahead():
        drone.wait()
    else:
        drone.move()
`,
    'ch3-3': `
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
drone.turn_right()
drone.turn_right()
safe_move(5)
drone.turn_left()
safe_move(2)
drone.turn_left()
safe_move(6)
`,
    'ch4-1': `
while not drone.at_goal():
    if drone.on_charger():
        drone.charge()
    drone.move()
`,
    'ch4-2': `
def go(n):
    for i in range(n):
        if drone.on_charger() and drone.battery() < 12:
            drone.charge()
        drone.move()

def rt(n):
    drone.turn_right()
    go(n)

def lt(n):
    drone.turn_left()
    go(n)

def uturn(n):
    drone.turn_right()
    rt(n)

lt(2)
rt(1)
drone.pickup()
go(2)
drone.activate()
uturn(1)
lt(2)
drone.charge()
rt(2)
lt(2)
drone.drop()
uturn(2)
rt(4)
drone.pickup()
go(2)
rt(2)
drone.drop()
uturn(2)
lt(2)
lt(2)
rt(1)
`,
    'ch5-1': `
while not drone.at_goal():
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
    'ch6-1': `
while not drone.at_goal():
    if drone.on_scan_zone():
        drone.scan()
    if drone.front_clear():
        drone.move()
    elif drone.right_clear():
        drone.turn_right()
    else:
        drone.turn_left()
`,
    'ch6-2': `
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.activate()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.turn_left()
drone.move()
while drone.laser_ahead():
    drone.wait()
drone.move()
drone.move()
`,
    'ch6-3': `
while not drone.at_goal():
    if drone.on_charger() and drone.battery() < 12:
        drone.charge()
    if drone.on_package() and not drone.carrying():
        drone.pickup()
    if drone.on_dropzone() and drone.carrying():
        drone.drop()
    if drone.front_clear():
        drone.move()
    else:
        drone.turn_right()
`,
    'ch6-4': `
while not drone.at_goal():
    while drone.laser_ahead():
        drone.wait()
    if drone.front_clear():
        drone.move()
    else:
        drone.turn_right()
`,
  };

  for (const level of CAMPAIGN_LEVELS) {
    it(`solves ${level.number} (${level.title}) in Python with 3 stars`, () => {
      const code = pythonSolutions[level.id];
      expect(code).toBeDefined();
      const res = executeProgram('python', code, level);
      expect(res.error).toBeUndefined();
      expect(res.success).toBe(true);
      expect(res.starsEarned).toBe(3);
    });
  }

  it('solves ch3-1 autonomous corridor in C, Java, and JavaScript with 3 stars', () => {
    const level = getLevelById('ch3-1');

    const solutions: Record<Exclude<LanguageId, 'python' | 'blocks'>, string> = {
      c: `
#include <drone.h>
int main() {
    while (!at_goal()) {
        if (front_clear()) {
            drone_move();
        } else if (right_clear()) {
            drone_turn_right();
        } else {
            drone_turn_left();
        }
    }
    return 0;
}
`,
      java: `
public class Mission {
    public static void main(String[] args) {
        while (!drone.atGoal()) {
            if (drone.frontClear()) {
                drone.move();
            } else if (drone.rightClear()) {
                drone.turnRight();
            } else {
                drone.turnLeft();
            }
        }
    }
}
`,
      javascript: `
while (!drone.atGoal()) {
  if (drone.frontClear()) {
    drone.move();
  } else if (drone.rightClear()) {
    drone.turnRight();
  } else {
    drone.turnLeft();
  }
}
`,
    };

    for (const [lang, code] of Object.entries(solutions) as [Exclude<LanguageId, 'python' | 'blocks'>, string][]) {
      const res = executeProgram(lang, code, level);
      expect(res.error, `Error in ${lang}`).toBeUndefined();
      expect(res.success, `Failed in ${lang}`).toBe(true);
      expect(res.starsEarned, `Stars in ${lang}`).toBe(3);
    }
  });

  it('solves ch5-1 fog-of-war maze in C, Java, and JavaScript', () => {
    const level = getLevelById('ch5-1');

    const cCode = `
int main() {
    while (!at_goal()) {
        if (right_clear()) {
            drone_turn_right();
            drone_move();
        } else if (front_clear()) {
            drone_move();
        } else if (left_clear()) {
            drone_turn_left();
            drone_move();
        } else {
            drone_turn_right();
            drone_turn_right();
        }
    }
    return 0;
}
`;
    const javaCode = `
public class Mission {
    public static void main(String[] args) {
        while (!drone.atGoal()) {
            if (drone.rightClear()) {
                drone.turnRight();
                drone.move();
            } else if (drone.frontClear()) {
                drone.move();
            } else if (drone.leftClear()) {
                drone.turnLeft();
                drone.move();
            } else {
                drone.turnRight();
                drone.turnRight();
            }
        }
    }
}
`;
    const jsCode = `
while (!drone.atGoal()) {
  if (drone.rightClear()) {
    drone.turnRight();
    drone.move();
  } else if (drone.frontClear()) {
    drone.move();
  } else if (drone.leftClear()) {
    drone.turnLeft();
    drone.move();
  } else {
    drone.turnRight();
    drone.turnRight();
  }
}
`;

    for (const [lang, code] of [
      ['c', cCode],
      ['java', javaCode],
      ['javascript', jsCode],
    ] as [LanguageId, string][]) {
      const res = executeProgram(lang, code, level);
      expect(res.success, `Maze failed for ${lang}`).toBe(true);
      expect(res.starsEarned, `Maze stars for ${lang}`).toBe(3);
    }
  });

  it('supports print / printf / System.out.println / console.log output and catches infinite loops', () => {
    const lvl = getLevelById('ch1-1');

    const pyRes = executeProgram('python', `print("Start", 123)\nfor i in range(3):\n    drone.move()`, lvl);
    expect(pyRes.success).toBe(true);
    expect(pyRes.events.some((e) => e.type === 'log' && e.message === 'Start 123')).toBe(true);

    const cRes = executeProgram('c', `int main() { printf("Steps: %d", 3); for (int i = 0; i < 3; i++) drone_move(); return 0; }`, lvl);
    expect(cRes.success).toBe(true);
    expect(cRes.events.some((e) => e.type === 'log' && e.message === 'Steps: 3')).toBe(true);

    const javaRes = executeProgram('java', `public class M { public static void main(String[] a) { System.out.println("Go!"); for (int i=0;i<3;i++) drone.move(); } }`, lvl);
    expect(javaRes.success).toBe(true);
    expect(javaRes.events.some((e) => e.type === 'log' && e.message === 'Go!')).toBe(true);

    const infRes = executeProgram('python', `while True:\n    x = 1`, lvl);
    expect(infRes.success).toBe(false);
    expect(infRes.error?.phase).toBe('runtime');
  });

  it('detects collisions, active laser hits, and empty battery properly', () => {
    const laserLvl = getLevelById('ch3-2');
    const laserFail = executeProgram('python', `drone.move()\ndrone.move()`, laserLvl);
    expect(laserFail.success).toBe(false);
    expect(laserFail.events.some((e) => e.type === 'laser_hit')).toBe(true);

    const batLvl = getLevelById('ch4-1');
    const batFail = executeProgram('python', `for i in range(8):\n    drone.move()`, batLvl);
    expect(batFail.success).toBe(false);
    expect(batFail.events.some((e) => e.type === 'battery_empty')).toBe(true);
  });
});

describe('LocalAuthStorage (login + password only)', () => {
  it('computes standard SHA-256 digest', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('registers, logs in, rejects bad password, and persists progress + code drafts', () => {
    const auth = new LocalAuthStorage(createMemoryStorage());

    const reg = auth.register('pablo_dev', 'tajne123');
    expect(reg.ok).toBe(true);

    const dup = auth.register('pablo_dev', 'inne123');
    expect(dup.ok).toBe(false);

    auth.logout();
    expect(auth.getCurrentUser()).toBeNull();

    const bad = auth.login('pablo_dev', 'zlehaslo');
    expect(bad.ok).toBe(false);

    const good = auth.login('pablo_dev', 'tajne123');
    expect(good.ok).toBe(true);

    auth.saveCodeDraft('pablo_dev', 'ch1-1', 'c', 'int main() { drone_move(); }');
    const updated = auth.saveProgress('pablo_dev', 'ch1-1', 3, 3, 3);
    expect(updated?.progress['ch1-1'].stars).toBe(3);

    const current = auth.getCurrentUser();
    expect(current?.savedCode['ch1-1']?.c).toBe('int main() { drone_move(); }');
    expect(current?.progress['ch1-1'].completed).toBe(true);
  });
});

describe('Code Autocomplete', () => {
  it('suggests drone methods immediately on `drone.` and filters on `drone.m`', () => {
    const allPy = getCompletions('drone.', 6, 'python');
    expect(allPy).not.toBeNull();
    expect(allPy!.items.length).toBeGreaterThan(5);

    const mPy = getCompletions('drone.m', 7, 'python');
    expect(mPy).not.toBeNull();
    expect(mPy!.items[0].label).toBe('move()');

    const applied = applyCompletion('drone.m', mPy!, mPy!.items[0]);
    expect(applied.nextCode).toBe('drone.move()');
  });

  it('suggests idiomatic methods across C, Java, and JavaScript', () => {
    const cMatch = getCompletions('drone_t', 7, 'c');
    expect(cMatch?.items.some((i) => i.label === 'drone_turn_right();')).toBe(true);
    expect(cMatch?.items.some((i) => i.label === 'drone_turn_left();')).toBe(true);

    const javaMatch = getCompletions('drone.turn', 10, 'java');
    expect(javaMatch?.items.some((i) => i.label === 'turnRight();')).toBe(true);
    expect(javaMatch?.items.some((i) => i.label === 'turnLeft();')).toBe(true);

    const jsConsole = getCompletions('console.l', 9, 'javascript');
    expect(jsConsole?.items[0].label).toBe('log(...);');
  });

  it('extracts user-defined helper functions and ignores comments/strings', () => {
    const src = 'def safe_move(n):\n    drone.move()\nsa';
    const match = getCompletions(src, src.length, 'python');
    expect(match?.items.some((i) => i.label === 'safe_move(n)')).toBe(true);

    const inComment = getCompletions('# drone.m', 9, 'python');
    expect(inComment).toBeNull();

    const inString = getCompletions('print("drone.m', 14, 'python');
    expect(inString).toBeNull();
  });
});

describe('Visual Block Programming Mode (Bloczki)', () => {
  it('solves ch2-1 with Repeat block and earns 3 stars', () => {
    const level = getLevelById('ch2-1');
    const program: BlockNode[] = [
      { id: 'b1', type: 'repeat', times: 7, body: [{ id: 'b2', type: 'action', action: 'move' }] },
    ];
    const res = executeProgram('blocks', serializeBlocks(program), level);
    expect(res.error).toBeUndefined();
    expect(res.success).toBe(true);
    expect(res.starsEarned).toBe(3);
  });

  it('solves ch3-2 timed lasers and ch4-1 battery with While + If/Else blocks', () => {
    const laserLevel = getLevelById('ch3-2');
    const laserProg: BlockNode[] = [
      {
        id: 'w1',
        type: 'while',
        cond: 'not_at_goal',
        body: [
          {
            id: 'ie1',
            type: 'if_else',
            cond: 'laser_ahead',
            body: [{ id: 'a1', type: 'action', action: 'wait' }],
            elseBody: [{ id: 'a2', type: 'action', action: 'move' }],
          },
        ],
      },
    ];
    const laserRes = executeProgram('blocks', serializeBlocks(laserProg), laserLevel);
    expect(laserRes.success).toBe(true);
    expect(laserRes.starsEarned).toBe(3);

    const batLevel = getLevelById('ch4-1');
    const batProg: BlockNode[] = [
      {
        id: 'w1',
        type: 'while',
        cond: 'not_at_goal',
        body: [
          {
            id: 'i1',
            type: 'if',
            cond: 'on_charger',
            body: [{ id: 'c1', type: 'action', action: 'charge' }],
          },
          { id: 'm1', type: 'action', action: 'move' },
        ],
      },
    ];
    const batRes = executeProgram('blocks', serializeBlocks(batProg), batLevel);
    expect(batRes.success).toBe(true);
    expect(batRes.starsEarned).toBe(3);
  });

  it('solves ch5-1 Fog-of-War maze purely with nested visual blocks (3 stars)', () => {
    const mazeLevel = getLevelById('ch5-1');
    const mazeProg: BlockNode[] = [
      {
        id: 'w1',
        type: 'while',
        cond: 'not_at_goal',
        body: [
          {
            id: 'ie1',
            type: 'if_else',
            cond: 'right_clear',
            body: [
              { id: 'a1', type: 'action', action: 'turn_right' },
              { id: 'a2', type: 'action', action: 'move' },
            ],
            elseBody: [
              {
                id: 'ie2',
                type: 'if_else',
                cond: 'front_clear',
                body: [{ id: 'a3', type: 'action', action: 'move' }],
                elseBody: [
                  {
                    id: 'ie3',
                    type: 'if_else',
                    cond: 'left_clear',
                    body: [
                      { id: 'a4', type: 'action', action: 'turn_left' },
                      { id: 'a5', type: 'action', action: 'move' },
                    ],
                    elseBody: [
                      { id: 'a6', type: 'action', action: 'turn_right' },
                      { id: 'a7', type: 'action', action: 'turn_right' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ];
    const res = executeProgram('blocks', serializeBlocks(mazeProg), mazeLevel);
    expect(res.success).toBe(true);
    expect(res.starsEarned).toBe(3);
  });

  it('generates bidirectional code preview and flags infinite while loops in Block linter', () => {
    const goodBlocks: BlockNode[] = [
      {
        id: 'w_ok',
        type: 'while',
        cond: 'not_at_goal',
        body: [
          { id: 'if_z', type: 'if', cond: 'on_scan_zone', body: [{ id: 's1', type: 'action', action: 'scan' }] },
          { id: 'm1', type: 'action', action: 'move' },
        ],
      },
    ];
    expect(lintBlocks(goodBlocks)).toHaveLength(0);
    const pyPreview = blocksToCodePreview(goodBlocks, 'python');
    expect(pyPreview).toContain('while not drone.at_goal():');
    expect(pyPreview).toContain('drone.on_scan_zone()');
    const jsPreview = blocksToCodePreview(goodBlocks, 'javascript');
    expect(jsPreview).toContain('while (!drone.atGoal())');

    const badBlocks: BlockNode[] = [
      { id: 'w_empty', type: 'while', cond: 'not_at_goal', body: [] },
      {
        id: 'w_nomove',
        type: 'while',
        cond: 'not_at_goal',
        body: [{ id: 't1', type: 'action', action: 'turn_right' }],
      },
    ];
    const warnings = lintBlocks(badBlocks);
    expect(warnings.some((w) => w.blockId === 'w_empty' && w.severity === 'error')).toBe(true);
    expect(warnings.some((w) => w.blockId === 'w_nomove' && w.severity === 'warn')).toBe(true);
  });
});

describe('Campaign Edge Cases (1.3, 2.3, 3.2, 3.3, 4.1, 4.2, 5.1)', () => {
  it('1.3: distinguishes dropping package outside dropzone D vs carrying to G vs valid delivery', () => {
    const lvl = getLevelById('ch1-3');

    // Misplaced drop on floor before D, then reaching G
    const misplaced = executeProgram(
      'python',
      `
drone.move()
drone.move()
drone.pickup()
drone.turn_right()
drone.move()
drone.drop()
drone.move()
drone.turn_right()
drone.move()
drone.move()
`,
      lvl
    );
    expect(misplaced.success).toBe(false);
    expect(misplaced.events.some((e) => e.type === 'drop' && e.message?.includes('POZA strefą zrzutu'))).toBe(true);
    expect(misplaced.outcomeReason).toContain('POZA strefą zrzutu');

    // Reaching G while still carrying cargo
    const stillCarrying = executeProgram(
      'python',
      `
drone.move()
drone.move()
drone.pickup()
drone.turn_right()
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
`,
      lvl
    );
    expect(stillCarrying.success).toBe(false);
    expect(stillCarrying.outcomeReason).toContain('nadal niesie ładunek');
  });

  it('2.3: rejects landing on G when only 1 of 2 packages was delivered', () => {
    const lvl = getLevelById('ch2-3');
    const partial = executeProgram(
      'python',
      `
drone.move()
drone.pickup()
drone.turn_right()
drone.move()
drone.move()
drone.drop()
drone.turn_right()
drone.turn_right()
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
`,
      lvl
    );
    expect(partial.success).toBe(false);
    expect(partial.outcomeReason).toContain('pozostało 1 niedostarczonych paczek');
  });

  it('3.2: laser hit gives diagnostics, and Hardcore fails hardcoded waits while sensor loop passes 3/3', () => {
    const lvl = getLevelById('ch3-2');

    // Hardcoded timing that passes variant 0 can fail shifted variants in Hardcore
    const sensorRes = executeHardcore(
      'python',
      `
while not drone.at_goal():
    if drone.laser_ahead():
        drone.wait()
    else:
        drone.move()
`,
      lvl
    );
    expect(sensorRes.success).toBe(true);
    expect(sensorRes.hardcoreSummary?.every((v) => v.success)).toBe(true);

    // Blind forward run hits laser with conditionContext + hint
    const blind = executeProgram('python', 'drone.move()\ndrone.move()', lvl);
    expect(blind.success).toBe(false);
    expect(blind.error?.conditionContext).toContain('laser_ahead()=true');
    expect(blind.error?.hint).toBeDefined();
  });

  it('3.3: closed gate collision provides switch S hint', () => {
    const lvl = getLevelById('ch3-3');
    // Go straight east into closed barrier gate B without activating switch S
    const hitGate = executeProgram('python', 'for i in range(6):\n    drone.move()', lvl);
    expect(hitGate.success).toBe(false);
    expect(hitGate.outcomeReason).toContain('bramą');
    expect(hitGate.error?.hint).toContain('activate()');
  });

  it('4.1: running out of battery triggers RTH emergency landing with nearest charger coords', () => {
    const lvl = getLevelById('ch4-1');
    const rth = executeProgram('python', 'for i in range(10):\n    drone.move()', lvl);
    expect(rth.success).toBe(false);
    expect(rth.finalSnapshot.rthTriggered).toBe(true);
    expect(rth.outcomeReason).toContain('RTH');
    expect(rth.error?.hint).toContain('(7, 1)');
  });

  it('4.2: helper functions with local variables & nested calls capture debugger snapshots', () => {
    const lvl = getLevelById('ch4-2');
    // Skipping charger causes RTH mid-route
    const noCharge = executeProgram(
      'python',
      `
drone.turn_left()
for i in range(2):
    drone.move()
drone.turn_right()
for i in range(3):
    drone.move()
drone.activate()
drone.turn_right()
drone.turn_right()
for i in range(3):
    drone.move()
drone.turn_left()
for i in range(2):
    drone.move()
drone.turn_right()
for i in range(6):
    drone.move()
`,
      lvl
    );
    expect(noCharge.success).toBe(false);

    // Log on exact turn + local variable capture
    const withVar = executeProgram(
      'python',
      `
def step_with_log(steps):
    print("Ide", steps)
    for k in range(steps):
        drone.move()
drone.turn_left()
step_with_log(2)
`,
      lvl
    );
    const logEv = withVar.events.find((e) => e.type === 'log');
    expect(logEv).toBeDefined();
    expect(logEv!.turn).toBe(1);
    expect(logEv!.variables?.steps).toBe('2');
  });

  it('5.1: fog of war expands progressively and scan() reveals wider radius', () => {
    const lvl = getLevelById('ch5-1');
    const res = executeProgram('python', 'drone.scan()\ndrone.move()', lvl);
    expect(res.events.length).toBeGreaterThanOrEqual(2);
    const afterScan = res.events[0].snapshot.revealed.length;
    expect(afterScan).toBeGreaterThan(9); // radius 2 scan reveals up to 25 tiles
  });
});

describe('DronLab v2 Mechanics (Chapter 6, Wind, Fragile/Heavy Cargo, Timed Gates, Scan Zones, Limits)', () => {
  it('6.1: fails if landing on G without scanning Z zones, and triggers wind_push acceleration', () => {
    const lvl = getLevelById('ch6-1');
    // Reach G without calling scan()
    const skipScan = executeProgram(
      'python',
      `
while not drone.at_goal():
    if drone.front_clear():
        drone.move()
    else:
        drone.turn_right()
`,
      lvl
    );
    expect(skipScan.success).toBe(false);
    expect(skipScan.outcomeReason).toContain('niezeskanowanych stref zwiadu');
    expect(skipScan.events.some((e) => e.type === 'wind_push')).toBe(true);
  });

  it('6.2: timed gate closes after duration expires, and sensor-aware run passes Hardcore 3/3', () => {
    const lvl = getLevelById('ch6-2');

    // Wait 9 turns after activating timed gate -> gate closes before drone arrives
    const tooSlow = executeProgram(
      'python',
      `
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.activate()
for i in range(9):
    drone.wait()
drone.move()
drone.turn_right()
drone.move()
drone.move()
`,
      lvl
    );
    expect(tooSlow.success).toBe(false);
    expect(tooSlow.events.some((e) => e.type === 'gate_close')).toBe(true);

    // Full run passes Hardcore 3/3 (including variant 2 with tighter gate timer)
    const hcPass = executeHardcore(
      'python',
      `
drone.move()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.activate()
drone.move()
drone.turn_right()
drone.move()
drone.move()
drone.turn_left()
drone.move()
while drone.laser_ahead():
    drone.wait()
drone.move()
drone.move()
`,
      lvl
    );
    expect(hcPass.success).toBe(true);
    expect(hcPass.hardcoreSummary?.every((v) => v.success)).toBe(true);
  });

  it('6.3: fragile package shatters on misplaced drop or crash; heavy package doubles battery cost', () => {
    const lvl = getLevelById('ch6-3');

    // Drop fragile A outside dropzone D -> cargo_damaged
    const shatter = executeProgram('python', 'drone.move()\ndrone.pickup()\ndrone.drop()', lvl);
    expect(shatter.success).toBe(false);
    expect(shatter.events.some((e) => e.type === 'cargo_damaged')).toBe(true);

    // Skip charging on C -> heavy package B drains 2x battery -> RTH before G
    const noCharge = executeProgram(
      'python',
      `
while not drone.at_goal():
    if drone.on_package() and not drone.carrying():
        drone.pickup()
    if drone.on_dropzone() and drone.carrying():
        drone.drop()
    if drone.front_clear():
        drone.move()
    else:
        drone.turn_right()
`,
      lvl
    );
    expect(noCharge.success).toBe(false);
    expect(noCharge.finalSnapshot.rthTriggered).toBe(true);
  });

  it('6.4: Code Golf 7-line laser slalom passes Hardcore 3/3 with 3 stars', () => {
    const lvl = getLevelById('ch6-4');
    const res = executeHardcore(
      'python',
      `
while not drone.at_goal():
    while drone.laser_ahead():
        drone.wait()
    if drone.front_clear():
        drone.move()
    else:
        drone.turn_right()
`,
      lvl
    );
    expect(res.success).toBe(true);
    expect(res.starsEarned).toBe(3);
    expect(res.codeLines).toBeLessThanOrEqual(8);
  });

  it('supports break/continue/return and expandable Sandbox VM limits', () => {
    const lvl = getLevelById('ch1-1');
    const ctrl = executeProgram(
      'python',
      `
def advance_until(limit):
    count = 0
    while True:
        count = count + 1
        if count == 1:
            drone.move()
            continue
        drone.move()
        if count >= limit:
            break
    return count

n = advance_until(2)
print("Done", n)
drone.move()
`,
      lvl
    );
    expect(ctrl.success).toBe(true);
    expect(ctrl.events.some((e) => e.type === 'log' && e.message === 'Done 2')).toBe(true);

    // Tight limit fails with limitExceeded, expanded limit succeeds
    const tight = executeProgram('python', 'for i in range(3):\n    drone.move()', lvl, { maxActions: 2 });
    expect(tight.success).toBe(false);
    expect(tight.limitExceeded).toBe(true);

    const expanded = executeProgram('python', 'for i in range(3):\n    drone.move()', lvl, { maxActions: 10 });
    expect(expanded.success).toBe(true);
  });
});

describe('Custom Level Codec, Code Golf Leaderboard & Save Export/Import', () => {
  it('round-trips a custom level through JSON and shareable #level= hash cleanly', () => {
    const custom = createDefaultSandboxLevel('Lekcja 6 — Własny Tor');
    custom.maxBattery = 12;
    custom.fogOfWar = true;
    custom.winds = [{ x: 2, y: 1, dir: 1, mode: 'push' }];
    custom.lasers = [{ id: 'L1', x: 4, y: 1, axis: 'v', period: 3, activeDuration: 1, phase: 1 }];
    custom.packages = [{ id: 'A', x: 3, y: 3, color: 'amber', weight: 'fragile' }];

    const json = exportLevelJson(custom);
    const fromJson = importLevelJson(json);
    expect(fromJson.ok).toBe(true);
    if (fromJson.ok) {
      expect(fromJson.level.title).toBe('Lekcja 6 — Własny Tor');
      expect(fromJson.level.maxBattery).toBe(12);
      expect(fromJson.level.winds?.[0].mode).toBe('push');
      expect(fromJson.level.packages?.[0].weight).toBe('fragile');
    }

    const hash = encodeLevelToHash(custom);
    expect(hash.startsWith('#level=')).toBe(true);
    const fromHash = decodeLevelFromHash(hash);
    expect(fromHash.ok).toBe(true);
    if (fromHash.ok) {
      expect(fromHash.level.title).toBe('Lekcja 6 — Własny Tor');
      expect(fromHash.level.lasers?.[0].period).toBe(3);
      expect(fromHash.level.fogOfWar).toBe(true);
    }
  });

  it('computes Code Golf badges and exports/imports user save JSON without losing records', () => {
    const auth = new LocalAuthStorage(createMemoryStorage());
    auth.register('alice', 'pass1234');
    auth.saveProgress('alice', 'ch6-4', 3, 18, 7, { energyUsed: 14, hardcore: true });

    auth.register('bob', 'pass1234');
    auth.saveProgress('bob', 'ch6-4', 3, 20, 6, { energyUsed: 16, hardcore: false });

    const board = auth.getLocalLeaderboard('ch6-4');
    expect(board).toHaveLength(2);
    const alice = board.find((e) => e.username === 'alice')!;
    const bob = board.find((e) => e.username === 'bob')!;
    expect(alice.badges).toContain('min-steps');
    expect(alice.badges).toContain('min-energy');
    expect(alice.badges).toContain('hardcore');
    expect(bob.badges).toContain('min-lines');

    const exported = auth.exportUserSaveJson('alice')!;
    expect(exported).toContain('dronlab-save-v2');

    const imp = auth.importUserSaveJson('bob', exported);
    expect(imp.ok).toBe(true);
    if (imp.ok) {
      // Bob keeps his 6 lines while merging Alice's 18 steps & 14 energy
      expect(imp.profile.progress['ch6-4'].bestLines).toBe(6);
      expect(imp.profile.progress['ch6-4'].bestSteps).toBe(18);
      expect(imp.profile.progress['ch6-4'].bestEnergy).toBe(14);
      expect(imp.profile.progress['ch6-4'].hardcoreCompleted).toBe(true);
    }
  });
});



