import { LanguageId, LevelDef, SimEvent, WorldSnapshot } from '../types';
import { DroneSimulator } from '../engine/simulator';
import { BlockNode, serializeBlocks } from '../lang/blocks';

export type RCAction =
  | 'move'
  | 'turn_left'
  | 'turn_right'
  | 'pickup'
  | 'drop'
  | 'activate'
  | 'charge'
  | 'wait'
  | 'scan';

export interface RCStepResult {
  events: SimEvent[];
  snapshot: WorldSnapshot;
  terminated: boolean;
  won: boolean;
  reason?: string;
}

/**
 * Live Remote-Control / Teach-by-Demo flight session.
 * Supports starting fresh from turn 0 OR taking over mid-simulation from any timeline snapshot (`overrideTurn`).
 */
export class RCSession {
  readonly level: LevelDef;
  private sim: DroneSimulator;
  private readonly initialSnapshot: WorldSnapshot | null;
  private readonly overrideTurn: number | undefined;
  private actions: RCAction[] = [];
  private allEvents: SimEvent[] = [];

  constructor(level: LevelDef, baseSnapshot?: WorldSnapshot, overrideTurn?: number) {
    this.level = level;
    this.initialSnapshot = baseSnapshot ? JSON.parse(JSON.stringify(baseSnapshot)) : null;
    this.overrideTurn = overrideTurn;
    this.sim = this.createSimulator();
  }

  private createSimulator(): DroneSimulator {
    const sim = new DroneSimulator(this.level, {
      maxActions: 400,
      actorId: 'player',
      overrideTurn: this.overrideTurn,
    });
    if (this.initialSnapshot) {
      sim.restoreFromSnapshot(this.initialSnapshot, this.overrideTurn ?? this.initialSnapshot.turn);
    }
    return sim;
  }

  getActions(): RCAction[] {
    return [...this.actions];
  }

  getEvents(): SimEvent[] {
    return [...this.allEvents];
  }

  getSnapshot(): WorldSnapshot {
    return this.sim.getSnapshot();
  }

  getOverrideTurn(): number | undefined {
    return this.overrideTurn;
  }

  isTerminated(): boolean {
    return this.sim.isTerminated;
  }

  hasWon(): boolean {
    return this.sim.hasWon;
  }

  private dispatchAction(sim: DroneSimulator, action: RCAction, line: number): void {
    switch (action) {
      case 'move':
        sim.move(line);
        break;
      case 'turn_left':
        sim.turnLeft(line);
        break;
      case 'turn_right':
        sim.turnRight(line);
        break;
      case 'pickup':
        sim.pickup(line);
        break;
      case 'drop':
        sim.drop(line);
        break;
      case 'activate':
        sim.activate(line);
        break;
      case 'charge':
        sim.charge(line);
        break;
      case 'wait':
        sim.wait(line);
        break;
      case 'scan':
        sim.scan(line);
        break;
    }
  }

  perform(action: RCAction): RCStepResult {
    if (this.sim.isTerminated) {
      return {
        events: [],
        snapshot: this.sim.getSnapshot(),
        terminated: true,
        won: this.sim.hasWon,
        reason: this.sim.failMessage ?? undefined,
      };
    }

    const beforeLen = this.sim.getEvents().length;
    const line = this.actions.length + 1;
    this.dispatchAction(this.sim, action, line);
    const allNow = this.sim.getEvents();
    const emitted = allNow.slice(beforeLen);

    // Record action even if it caused a crash so user can undo or see what happened
    this.actions.push(action);
    this.allEvents.push(...emitted);

    return {
      events: emitted,
      snapshot: this.sim.getSnapshot(),
      terminated: this.sim.isTerminated,
      won: this.sim.hasWon,
      reason: this.sim.failMessage ?? (this.sim.hasWon ? 'Misja ukończona w trybie RC!' : undefined),
    };
  }

  /** Rewinds the last recorded RC step by deterministically replaying N-1 actions. */
  undo(): WorldSnapshot {
    if (this.actions.length === 0) return this.sim.getSnapshot();
    const keep = this.actions.slice(0, -1);
    this.sim = this.createSimulator();
    this.actions = [];
    this.allEvents = [];
    for (const act of keep) {
      this.perform(act);
    }
    return this.sim.getSnapshot();
  }

  reset(): WorldSnapshot {
    this.sim = this.createSimulator();
    this.actions = [];
    this.allEvents = [];
    return this.sim.getSnapshot();
  }
}

interface CompressedChunk {
  action: RCAction;
  count: number;
}

function compressActions(actions: RCAction[]): CompressedChunk[] {
  const chunks: CompressedChunk[] = [];
  for (const act of actions) {
    const last = chunks[chunks.length - 1];
    if (last && last.action === act) {
      last.count++;
    } else {
      chunks.push({ action: act, count: 1 });
    }
  }
  return chunks;
}

function actionStatement(action: RCAction, lang: Exclude<LanguageId, 'blocks'>): string {
  if (lang === 'python') {
    const map: Record<RCAction, string> = {
      move: 'drone.move()',
      turn_left: 'drone.turn_left()',
      turn_right: 'drone.turn_right()',
      pickup: 'drone.pickup()',
      drop: 'drone.drop()',
      activate: 'drone.activate()',
      charge: 'drone.charge()',
      wait: 'drone.wait()',
      scan: 'drone.scan()',
    };
    return map[action];
  }
  if (lang === 'c') {
    const map: Record<RCAction, string> = {
      move: 'drone_move();',
      turn_left: 'drone_turn_left();',
      turn_right: 'drone_turn_right();',
      pickup: 'drone_pickup();',
      drop: 'drone_drop();',
      activate: 'drone_activate();',
      charge: 'drone_charge();',
      wait: 'drone_wait();',
      scan: 'drone_scan();',
    };
    return map[action];
  }
  if (lang === 'java') {
    const map: Record<RCAction, string> = {
      move: 'drone.move();',
      turn_left: 'drone.turnLeft();',
      turn_right: 'drone.turnRight();',
      pickup: 'drone.pickup();',
      drop: 'drone.drop();',
      activate: 'drone.activate();',
      charge: 'drone.charge();',
      wait: 'drone.waitTurn();',
      scan: 'drone.scan();',
    };
    return map[action];
  }
  const map: Record<RCAction, string> = {
    move: 'drone.move();',
    turn_left: 'drone.turnLeft();',
    turn_right: 'drone.turnRight();',
    pickup: 'drone.pickup();',
    drop: 'drone.drop();',
    activate: 'drone.activate();',
    charge: 'drone.charge();',
    wait: 'drone.wait();',
    scan: 'drone.scan();',
  };
  return map[action];
}

/**
 * Generates clean, loop-compressed code (or visual blocks JSON) from a recorded RC Teach-by-Demo flight.
 * Runs of >= 3 identical move/wait commands are automatically folded into idiomatic for/repeat loops.
 */
export function actionsToCode(actions: RCAction[], lang: LanguageId): string {
  const chunks = compressActions(actions);

  if (lang === 'blocks') {
    let uid = 1;
    const nodes: BlockNode[] = [];
    for (const ch of chunks) {
      if ((ch.action === 'move' || ch.action === 'wait') && ch.count >= 3) {
        nodes.push({
          id: `rc_${uid++}`,
          type: 'repeat',
          times: ch.count,
          body: [{ id: `rc_${uid++}`, type: 'action', action: ch.action }],
        });
      } else {
        for (let i = 0; i < ch.count; i++) {
          nodes.push({ id: `rc_${uid++}`, type: 'action', action: ch.action });
        }
      }
    }
    return serializeBlocks(nodes);
  }

  const lines: string[] = [];
  const header =
    lang === 'python'
      ? '# Szkic wygenerowany z nagrania RC (Teach-by-Demo)'
      : '// Szkic wygenerowany z nagrania RC (Teach-by-Demo)';
  lines.push(header);

  const indent = lang === 'java' ? '        ' : lang === 'c' ? '    ' : '';
  const bodyLines: string[] = [];

  for (const ch of chunks) {
    const stmt = actionStatement(ch.action, lang);
    if ((ch.action === 'move' || ch.action === 'wait') && ch.count >= 3) {
      if (lang === 'python') {
        bodyLines.push(`for i in range(${ch.count}):`);
        bodyLines.push(`    ${stmt}`);
      } else if (lang === 'javascript') {
        bodyLines.push(`for (let i = 0; i < ${ch.count}; i++) {`);
        bodyLines.push(`  ${stmt}`);
        bodyLines.push(`}`);
      } else {
        bodyLines.push(`${indent}for (int i = 0; i < ${ch.count}; i++) {`);
        bodyLines.push(`${indent}    ${stmt}`);
        bodyLines.push(`${indent}}`);
      }
    } else {
      for (let i = 0; i < ch.count; i++) {
        bodyLines.push(`${indent}${stmt}`);
      }
    }
  }

  if (lang === 'c') {
    return `${header}\nint main() {\n${bodyLines.join('\n')}\n    return 0;\n}\n`;
  }
  if (lang === 'java') {
    return `${header}\npublic class Mission {\n    public static void main(String[] args) {\n${bodyLines.join('\n')}\n    }\n}\n`;
  }
  return `${header}\n${bodyLines.join('\n')}\n`;
}
