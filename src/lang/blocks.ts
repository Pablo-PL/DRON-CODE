import { LanguageId } from '../types';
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
  | 'scan'
  | 'turbo_move'
  | 'pulse_scan'
  | 'magnet_pull'
  | 'solar_charge';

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
  | 'on_scan_zone'
  | 'in_wind'
  | 'carrying'
  | 'gate_open'
  | 'heavy_package'
  | 'fragile_package'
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

export interface BlockLintWarning {
  blockId: string;
  severity: 'warn' | 'error';
  message: string;
}

export const ACTION_BLOCKS: ActionBlockMeta[] = [
  { action: 'move', label: 'Leć naprzód', shortDesc: '1 pole (1 tura)' },
  { action: 'turn_right', label: 'Obróć w prawo', shortDesc: '90° w prawo' },
  { action: 'turn_left', label: 'Obróć w lewo', shortDesc: '90° w lewo' },
  { action: 'pickup', label: 'Podnieś paczkę / plon', shortDesc: 'Magnes / Zbiór' },
  { action: 'drop', label: 'Odłóż paczkę / plon', shortDesc: 'Strefa D / Silos' },
  { action: 'activate', label: 'Aktywuj przełącznik', shortDesc: 'Otwórz bramę B' },
  { action: 'charge', label: 'Naładuj baterię', shortDesc: 'Na stacji C' },
  { action: 'wait', label: 'Czekaj 1 turę', shortDesc: 'Zawis w miejscu' },
  { action: 'scan', label: 'Skanuj / Nawodnij', shortDesc: 'Zwiad / pole Z' },
  { action: 'turbo_move', label: 'Turbo Lot (2 pola)', shortDesc: 'Umiejętność Farma' },
  { action: 'pulse_scan', label: 'Impuls 3x3', shortDesc: 'Umiejętność Farma' },
  { action: 'magnet_pull', label: 'Magnes Zdalny', shortDesc: 'Umiejętność Farma' },
  { action: 'solar_charge', label: 'Doładuj Solar', shortDesc: 'Umiejętność Farma' },
];

export const BLOCK_CONDITIONS: ConditionMeta[] = [
  { cond: 'not_at_goal', label: 'nie na celu G' },
  { cond: 'front_clear', label: 'przód wolny' },
  { cond: 'right_clear', label: 'prawo wolne' },
  { cond: 'left_clear', label: 'lewo wolne' },
  { cond: 'laser_ahead', label: 'laser przed dronem' },
  { cond: 'on_scan_zone', label: 'na strefie zwiadu Z' },
  { cond: 'in_wind', label: 'w prądzie powietrza' },
  { cond: 'on_charger', label: 'na ładowarce C' },
  { cond: 'on_package', label: 'na paczce' },
  { cond: 'on_dropzone', label: 'na strefie zrzutu D' },
  { cond: 'on_switch', label: 'na przełączniku S' },
  { cond: 'carrying', label: 'niesie paczkę' },
  { cond: 'gate_open', label: 'brama czasowa otwarta' },
  { cond: 'heavy_package', label: 'ciężka paczka (2x)' },
  { cond: 'fragile_package', label: 'delikatna paczka' },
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
    case 'on_scan_zone':
      return droneCallExpr('on_scan_zone', line);
    case 'in_wind':
      return droneCallExpr('in_wind', line);
    case 'carrying':
      return droneCallExpr('carrying', line);
    case 'gate_open':
      return {
        kind: 'binary',
        op: '>',
        left: droneCallExpr('gate_timer', line),
        right: { kind: 'number', value: 0, line },
        line,
      };
    case 'heavy_package':
      return {
        kind: 'binary',
        op: '==',
        left: droneCallExpr('package_type', line),
        right: { kind: 'string', value: 'heavy', line },
        line,
      };
    case 'fragile_package':
      return {
        kind: 'binary',
        op: '==',
        left: droneCallExpr('package_type', line),
        right: { kind: 'string', value: 'fragile', line },
        line,
      };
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

/**
 * Bidirectional code preview: translates visual blocks into clean Python, JS, Java, or C code
 * so learners immediately see what code each block structure generates.
 */
export function blocksToCodePreview(
  blocks: BlockNode[],
  targetLang: Exclude<LanguageId, 'blocks'> = 'python'
): string {
  const actionCode = (action: BlockActionKind): string => {
    if (targetLang === 'python') return `drone.${action}()`;
    if (targetLang === 'c') return `drone_${action}();`;
    const camelMap: Record<BlockActionKind, string> = {
      move: 'move',
      turn_right: 'turnRight',
      turn_left: 'turnLeft',
      pickup: 'pickup',
      drop: 'drop',
      activate: 'activate',
      charge: 'charge',
      wait: targetLang === 'java' ? 'waitTurn' : 'wait',
      scan: 'scan',
      turbo_move: 'turboMove',
      pulse_scan: 'pulseScan',
      magnet_pull: 'magnetPull',
      solar_charge: 'solarCharge',
    };
    return `drone.${camelMap[action]}();`;
  };

  const condCode = (cond: BlockConditionKind): string => {
    if (targetLang === 'python') {
      const pyMap: Record<BlockConditionKind, string> = {
        not_at_goal: 'not drone.at_goal()',
        front_clear: 'drone.front_clear()',
        right_clear: 'drone.right_clear()',
        left_clear: 'drone.left_clear()',
        laser_ahead: 'drone.laser_ahead()',
        on_package: 'drone.on_package()',
        on_dropzone: 'drone.on_dropzone()',
        on_charger: 'drone.on_charger()',
        on_switch: 'drone.on_switch()',
        on_scan_zone: 'drone.on_scan_zone()',
        in_wind: 'drone.in_wind()',
        carrying: 'drone.carrying()',
        gate_open: 'drone.gate_timer() > 0',
        heavy_package: 'drone.package_type() == "heavy"',
        fragile_package: 'drone.package_type() == "fragile"',
        low_battery: 'drone.battery() < 10',
      };
      return pyMap[cond];
    }
    if (targetLang === 'c') {
      const cMap: Record<BlockConditionKind, string> = {
        not_at_goal: '!at_goal()',
        front_clear: 'front_clear()',
        right_clear: 'right_clear()',
        left_clear: 'left_clear()',
        laser_ahead: 'laser_ahead()',
        on_package: 'on_package()',
        on_dropzone: 'on_dropzone()',
        on_charger: 'on_charger()',
        on_switch: 'on_switch()',
        on_scan_zone: 'on_scan_zone()',
        in_wind: 'in_wind()',
        carrying: 'is_carrying()',
        gate_open: 'gate_timer() > 0',
        heavy_package: 'package_type() == "heavy"',
        fragile_package: 'package_type() == "fragile"',
        low_battery: 'get_battery() < 10',
      };
      return cMap[cond];
    }
    const batCall = targetLang === 'java' ? 'drone.getBattery()' : 'drone.battery()';
    const jsMap: Record<BlockConditionKind, string> = {
      not_at_goal: '!drone.atGoal()',
      front_clear: 'drone.frontClear()',
      right_clear: 'drone.rightClear()',
      left_clear: 'drone.leftClear()',
      laser_ahead: 'drone.laserAhead()',
      on_package: 'drone.onPackage()',
      on_dropzone: 'drone.onDropzone()',
      on_charger: 'drone.onCharger()',
      on_switch: 'drone.onSwitch()',
      on_scan_zone: 'drone.onScanZone()',
      in_wind: 'drone.inWind()',
      carrying: 'drone.isCarrying()',
      gate_open: 'drone.gateTimer() > 0',
      heavy_package: 'drone.packageType() == "heavy"',
      fragile_package: 'drone.packageType() == "fragile"',
      low_battery: `${batCall} < 10`,
    };
    return jsMap[cond];
  };

  let loopDepth = 0;
  const renderList = (nodes: BlockNode[], indent: number): string[] => {
    const pad = '    '.repeat(indent);
    if (nodes.length === 0) {
      return [targetLang === 'python' ? `${pad}pass` : `${pad}// pusty blok`];
    }
    const lines: string[] = [];
    for (const node of nodes) {
      if (node.type === 'action') {
        lines.push(`${pad}${actionCode(node.action)}`);
      } else if (node.type === 'repeat') {
        const v = ['i', 'j', 'k'][loopDepth % 3];
        loopDepth++;
        if (targetLang === 'python') {
          lines.push(`${pad}for ${v} in range(${node.times}):`);
          lines.push(...renderList(node.body, indent + 1));
        } else {
          const decl = targetLang === 'javascript' ? 'let' : 'int';
          lines.push(`${pad}for (${decl} ${v} = 0; ${v} < ${node.times}; ${v}++) {`);
          lines.push(...renderList(node.body, indent + 1));
          lines.push(`${pad}}`);
        }
        loopDepth--;
      } else if (node.type === 'while') {
        if (targetLang === 'python') {
          lines.push(`${pad}while ${condCode(node.cond)}:`);
          lines.push(...renderList(node.body, indent + 1));
        } else {
          lines.push(`${pad}while (${condCode(node.cond)}) {`);
          lines.push(...renderList(node.body, indent + 1));
          lines.push(`${pad}}`);
        }
      } else if (node.type === 'if') {
        if (targetLang === 'python') {
          lines.push(`${pad}if ${condCode(node.cond)}:`);
          lines.push(...renderList(node.body, indent + 1));
        } else {
          lines.push(`${pad}if (${condCode(node.cond)}) {`);
          lines.push(...renderList(node.body, indent + 1));
          lines.push(`${pad}}`);
        }
      } else {
        if (targetLang === 'python') {
          lines.push(`${pad}if ${condCode(node.cond)}:`);
          lines.push(...renderList(node.body, indent + 1));
          lines.push(`${pad}else:`);
          lines.push(...renderList(node.elseBody, indent + 1));
        } else {
          lines.push(`${pad}if (${condCode(node.cond)}) {`);
          lines.push(...renderList(node.body, indent + 1));
          lines.push(`${pad}} else {`);
          lines.push(...renderList(node.elseBody, indent + 1));
          lines.push(`${pad}}`);
        }
      }
    }
    return lines;
  };

  if (blocks.length === 0) {
    return targetLang === 'python' ? '# Brak klocków w programie' : '// Brak klocków w programie';
  }
  return renderList(blocks, 0).join('\n');
}

function collectActions(nodes: BlockNode[], out: Set<BlockActionKind>): void {
  for (const n of nodes) {
    if (n.type === 'action') {
      out.add(n.action);
    } else if (n.type === 'repeat' || n.type === 'while' || n.type === 'if') {
      collectActions(n.body, out);
    } else {
      collectActions(n.body, out);
      collectActions(n.elseBody, out);
    }
  }
}

/**
 * Static analyzer for visual blocks: warns users before running if a `while` loop lacks progress
 * (guaranteed infinite loop) or if control blocks are left empty.
 */
export function lintBlocks(blocks: BlockNode[]): BlockLintWarning[] {
  const warnings: BlockLintWarning[] = [];

  const visit = (nodes: BlockNode[]): void => {
    for (const node of nodes) {
      if (node.type === 'while') {
        const acts = new Set<BlockActionKind>();
        collectActions(node.body, acts);
        if (acts.size === 0) {
          warnings.push({
            blockId: node.id,
            severity: 'error',
            message: 'Pętla "Dopóki" nie zawiera żadnej akcji — spowoduje nieskończoną pętlę!',
          });
        } else if (node.cond === 'not_at_goal' && !acts.has('move') && !acts.has('turbo_move')) {
          warnings.push({
            blockId: node.id,
            severity: 'warn',
            message: 'Pętla "Dopóki nie na celu" nie zawiera "Leć naprzód" — dron nigdy nie dotrze do G.',
          });
        } else if (node.cond === 'laser_ahead' && !acts.has('wait') && !acts.has('turn_left') && !acts.has('turn_right')) {
          warnings.push({
            blockId: node.id,
            severity: 'warn',
            message: 'Pętla "Dopóki laser przed dronem" powinna zawierać "Czekaj 1 turę" lub obrót.',
          });
        }
        visit(node.body);
      } else if (node.type === 'repeat' || node.type === 'if') {
        if (node.body.length === 0) {
          warnings.push({
            blockId: node.id,
            severity: 'warn',
            message:
              node.type === 'repeat'
                ? 'Pętla "Powtórz" jest pusta — dodaj klocki do środka.'
                : 'Blok "Jeżeli" jest pusty — dodaj akcję w środku.',
          });
        }
        visit(node.body);
      } else if (node.type === 'if_else') {
        if (node.body.length === 0 && node.elseBody.length === 0) {
          warnings.push({
            blockId: node.id,
            severity: 'warn',
            message: 'Blok "Jeżeli / W przeciwnym razie" nie ma żadnych akcji.',
          });
        }
        visit(node.body);
        visit(node.elseBody);
      }
    }
  };

  visit(blocks);
  return warnings;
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
    'ch2-1': [{ id: 'start_rep_1', type: 'repeat', times: 3, body: [act('move', 2)] }],
    'ch2-2': [{ id: 'start_rep_1', type: 'repeat', times: 4, body: [act('move', 2)] }],
    'ch2-3': [
      { id: 'start_rep_1', type: 'repeat', times: 2, body: [act('move', 2), act('pickup', 3)] },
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
      { id: 'start_wh_1', type: 'while', cond: 'not_at_goal', body: [act('move', 2)] },
    ],
    'ch3-3': [
      act('turn_left', 1),
      { id: 'start_rep_2', type: 'repeat', times: 2, body: [act('move', 3)] },
    ],
    'ch4-1': [
      { id: 'start_wh_1', type: 'while', cond: 'not_at_goal', body: [act('move', 2)] },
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
    'ch6-1': [
      {
        id: 'start_wh_1',
        type: 'while',
        cond: 'not_at_goal',
        body: [
          { id: 'start_if_2', type: 'if', cond: 'on_scan_zone', body: [act('scan', 3)] },
          act('move', 4),
        ],
      },
    ],
    'ch6-2': [
      act('turn_left', 1),
      act('move', 2),
      act('activate', 3),
    ],
    'ch6-3': [
      act('move', 1),
      act('pickup', 2),
    ],
    'ch6-4': [
      {
        id: 'start_wh_1',
        type: 'while',
        cond: 'not_at_goal',
        body: [
          { id: 'start_wh_2', type: 'while', cond: 'laser_ahead', body: [act('wait', 3)] },
          act('move', 4),
        ],
      },
    ],
  };

  return serializeBlocks(starters[levelId] ?? [act('move', 1)]);
}
