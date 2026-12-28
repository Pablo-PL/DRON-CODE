import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS, getLevelById } from '../levels/campaign';
import { executeProgram } from '../lang';
import { LocalAuthStorage, sha256Hex } from '../auth/storage';
import { applyCompletion, getCompletions } from '../lang/autocomplete';
import { BlockNode, serializeBlocks } from '../lang/blocks';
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
});


