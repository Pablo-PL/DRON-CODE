import { Expr, ParseError, ProgramAST, Stmt } from './ast';

export type BlockActionKind =
  | 'move'
  | 'turn_right'
  | 'turn_left'
  | 'pickup'
  | 'drop'
  | 'activate'
  | 'charge'
  | 'wait'
  | 'scan';

export type BlockConditionKind =
  | 'not_at_goal'
  | 'front_clear'
  | 'right_clear'
  | 'left_clear'
  | 'laser_ahead'
  | 'on_package'
  | 'on_dropzone'
  | 'on_charger'
  | 'on_switch'
  | 'carrying'
  | 'low_battery';

export type BlockNode =
  | { id: string; type: 'action'; action: BlockActionKind }
  | { id: string; type: 'repeat'; times: number; body: BlockNode[] }
  | { id: string; type: 'while'; cond: BlockConditionKind; body: BlockNode[] }
  | { id: string; type: 'if'; cond: BlockConditionKind; body: BlockNode[] }
  | { id: string; type: 'if_else'; cond: BlockConditionKind; body: BlockNode[]; elseBody: BlockNode[] };

export interface ActionBlockMeta {
  action: BlockActionKind;
  label: string;
  shortDesc: string;
}

export interface ConditionMeta {
  cond: BlockConditionKind;
  label: string;
}

export const ACTION_BLOCKS: ActionBlockMeta[] = [
  { action: 'move', label: 'Leć naprzód', shortDesc: '1 pole prosto' },
  { action: 'turn_right', label: 'Obróć w prawo', shortDesc: '90° w prawo' },
  { action: 'turn_left', label: 'Obróć w lewo', shortDesc: '90° w lewo' },
  { action: 'pickup', label: 'Podnieś paczkę', shortDesc: 'Magnes' },
  { action: 'drop', label: 'Odłóż paczkę', shortDesc: 'Strefa zrzutu' },
  { action: 'activate', label: 'Aktywuj przełącznik', shortDesc: 'Otwórz bramę' },
  { action: 'charge', label: 'Naładuj baterię', shortDesc: 'Na stacji C' },
  { action: 'wait', label: 'Czekaj 1 turę', shortDesc: 'Zawis w miejscu' },
  { action: 'scan', label: 'Skanuj teren', shortDesc: 'Odkryj pole' },
];

export const BLOCK_CONDITIONS: ConditionMeta[] = [
  { cond: 'not_at_goal', label: 'nie na celu' },
  { cond: 'front_clear', label: 'przód wolny' },
  { cond: 'right_clear', label: 'prawo wolne' },
  { cond: 'left_clear', label: 'lewo wolne' },
  { cond: 'laser_ahead', label: 'laser przed dronem' },
  { cond: 'on_charger', label: 'na ładowarce' },
  { cond: 'on_package', label: 'na paczce' },
  { cond: 'on_dropzone', label: 'na strefie zrzutu' },
  { cond: 'on_switch', label: 'na przełączniku' },
  { cond: 'carrying', label: 'niesie paczkę' },
  { cond: 'low_battery', label: 'niska bateria (< 10)' },
];

let blockSeq = 1;
export function createBlockId(): string {
  return `blk_${Date.now().toString(36)}_${blockSeq++}`;
}

export function createActionBlock(action: BlockActionKind): BlockNode {
  return { id: createBlockId(), type: 'action', action };
}

export function createControlBlock(type: 'repeat' | 'while' | 'if' | 'if_else'): BlockNode {
  if (type === 'repeat') {
    return { id: createBlockId(), type: 'repeat', times: 3, body: [] };
  }
  if (type === 'while') {
    return { id: createBlockId(), type: 'while', cond: 'not_at_goal', body: [] };
  }
  if (type === 'if') {
    return { id: createBlockId(), type: 'if', cond: 'front_clear', body: [] };
  }
  return { id: createBlockId(), type: 'if_else', cond: 'front_clear', body: [], elseBody: [] };
}

function droneCallExpr(method: string, line: number): Expr {
  return {
    kind: 'call',
    callee: {
      kind: 'member',
      object: { kind: 'ident', name: 'drone', line },
      property: method,
      line,
    },
    args: [],
    line,
  };
}

function conditionToExpr(cond: BlockConditionKind, line: number): Expr {
  switch (cond) {
    case 'not_at_goal':
      return { kind: 'unary', op: 'not', expr: droneCallExpr('at_goal', line), line };
    case 'front_clear':
      return droneCallExpr('front_clear', line);
    case 'right_clear':
      return droneCallExpr('right_clear', line);
    case 'left_clear':
      return droneCallExpr('left_clear', line);
    case 'laser_ahead':
      return droneCallExpr('laser_ahead', line);
    case 'on_package':
      return droneCallExpr('on_package', line);
    case 'on_dropzone':
      return droneCallExpr('on_dropzone', line);
    case 'on_charger':
      return droneCallExpr('on_charger', line);
    case 'on_switch':
      return droneCallExpr('on_switch', line);
    case 'carrying':
      return droneCallExpr('carrying', line);
    case 'low_battery':
      return {
        kind: 'binary',
        op: '<',
        left: droneCallExpr('battery', line),
        right: { kind: 'number', value: 10, line },
        line,
      };
  }
}

export interface CompiledBlocks {
  ast: ProgramAST;
  lineToBlockId: Map<number, string>;
}

/**
 * Compiles a visual block tree into the unified DroneVM AST, assigning every block
 * a unique 1-based execution index (`line`) so playback highlights the exact running block.
 */
export function compileBlocks(blocks: BlockNode[]): CompiledBlocks {
  const lineToBlockId = new Map<number, string>();
  let nextLine = 1;
  let loopVarCounter = 0;

  const compileList = (nodes: BlockNode[]): Stmt[] => {
    const out: Stmt[] = [];
    for (const node of nodes) {
      const line = nextLine++;
      lineToBlockId.set(line, node.id);

      switch (node.type) {
        case 'action': {
          out.push({
            kind: 'expr_stmt',
            expr: droneCallExpr(node.action, line),
            line,
          });
          break;
        }
        case 'repeat': {
          const times = Math.max(0, Math.min(50, Math.trunc(node.times || 0)));
          const varName = `__blk_i_${loopVarCounter++}`;
          out.push({
            kind: 'for_in',
            varName,
            iterable: {
              kind: 'call',
              callee: { kind: 'ident', name: 'range', line },
              args: [{ kind: 'number', value: times, line }],
              line,
            },
            body: compileList(node.body),
            line,
          });
          break;
        }
        case 'while': {
          out.push({
            kind: 'while',
            cond: conditionToExpr(node.cond, line),
            body: compileList(node.body),
            line,
          });
          break;
        }
        case 'if': {
          out.push({
            kind: 'if',
            branches: [{ cond: conditionToExpr(node.cond, line), body: compileList(node.body), line }],
            elseBody: [],
            line,
          });
          break;
        }
        case 'if_else': {
          out.push({
            kind: 'if',
            branches: [{ cond: conditionToExpr(node.cond, line), body: compileList(node.body), line }],
            elseBody: compileList(node.elseBody),
            line,
          });
          break;
        }
      }
    }
    return out;
  };

  return {
    ast: { body: compileList(blocks) },
    lineToBlockId,
  };
}

export function countBlockNodes(blocks: BlockNode[]): number {
  let count = 0;
  for (const b of blocks) {
    count++;
    if (b.type === 'repeat' || b.type === 'while' || b.type === 'if') {
      count += countBlockNodes(b.body);
    } else if (b.type === 'if_else') {
      count += countBlockNodes(b.body) + countBlockNodes(b.elseBody);
    }
  }
  return Math.max(1, count);
}

export function serializeBlocks(blocks: BlockNode[]): string {
  return JSON.stringify(blocks);
}

export function deserializeBlocks(raw: string): BlockNode[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      throw new ParseError('Nieprawidłowa struktura programu z bloczków.', 1);
    }
    return parsed as BlockNode[];
  } catch (err) {
    if (err instanceof ParseError) throw err;
    throw new ParseError('Nie udało się odczytać programu z bloczków.', 1);
  }
}

export function parseBlocksProgram(source: string): ProgramAST {
  const nodes = deserializeBlocks(source);
  return compileBlocks(nodes).ast;
}

// Helper constructors for compact level starter block definitions
const act = (action: BlockActionKind, idx: number): BlockNode => ({
  id: `start_${action}_${idx}`,
  type: 'action',
  action,
});

export function getStarterBlocksJson(levelId: string): string {
  const starters: Record<string, BlockNode[]> = {
    'ch1-1': [act('move', 1)],
    'ch1-2': [act('move', 1), act('move', 2), act('turn_right', 3)],
    'ch1-3': [act('move', 1), act('move', 2), act('pickup', 3)],
    'ch2-1': [
      { id: 'start_rep_1', type: 'repeat', times: 3, body: [act('move', 2)] },
    ],
    'ch2-2': [
      { id: 'start_rep_1', type: 'repeat', times: 4, body: [act('move', 2)] },
    ],
    'ch2-3': [
      {
        id: 'start_rep_1',
        type: 'repeat',
        times: 2,
        body: [act('move', 2), act('pickup', 3)],
      },
    ],
    'ch3-1': [
      {
        id: 'start_wh_1',
        type: 'while',
        cond: 'not_at_goal',
        body: [
          {
            id: 'start_ife_2',
            type: 'if_else',
            cond: 'front_clear',
            body: [act('move', 3)],
            elseBody: [act('turn_right', 4)],
          },
        ],
      },
    ],
    'ch3-2': [
      {
        id: 'start_wh_1',
        type: 'while',
        cond: 'not_at_goal',
        body: [act('move', 2)],
      },
    ],
    'ch3-3': [
      act('turn_left', 1),
      { id: 'start_rep_2', type: 'repeat', times: 2, body: [act('move', 3)] },
    ],
    'ch4-1': [
      {
        id: 'start_wh_1',
        type: 'while',
        cond: 'not_at_goal',
        body: [act('move', 2)],
      },
    ],
    'ch4-2': [
      act('turn_left', 1),
      { id: 'start_rep_2', type: 'repeat', times: 2, body: [act('move', 3)] },
    ],
    'ch5-1': [
      {
        id: 'start_wh_1',
        type: 'while',
        cond: 'not_at_goal',
        body: [
          {
            id: 'start_ife_2',
            type: 'if_else',
            cond: 'right_clear',
            body: [act('turn_right', 3), act('move', 4)],
            elseBody: [act('move', 5)],
          },
        ],
      },
    ],
  };

  return serializeBlocks(starters[levelId] ?? [act('move', 1)]);
}
