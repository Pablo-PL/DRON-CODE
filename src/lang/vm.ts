import { Expr, ProgramAST, Stmt } from './ast';
import { DroneSimulator } from '../engine/simulator';

export type VMValue = number | string | boolean | null | VMValue[] | VMFunc | VMNamespace;

interface VMFunc {
  __type: 'func';
  name: string;
  params: string[];
  body: Stmt[];
  closure: Env;
}

interface VMNamespace {
  __type: 'ns';
  name: string;
}

export class VMRuntimeError extends Error {
  line: number;
  hint?: string;
  limitExceeded?: boolean;
  constructor(message: string, line: number, hint?: string, limitExceeded = false) {
    super(message);
    this.name = 'VMRuntimeError';
    this.line = line;
    this.hint = hint;
    this.limitExceeded = limitExceeded;
  }
}

class ReturnSignal {
  value: VMValue;
  constructor(value: VMValue) {
    this.value = value;
  }
}

class BreakSignal {}
class ContinueSignal {}

class Env {
  private values = new Map<string, VMValue>();
  parent: Env | null;

  constructor(parent: Env | null = null) {
    this.parent = parent;
  }

  define(name: string, val: VMValue): void {
    this.values.set(name, val);
  }

  assign(name: string, val: VMValue): void {
    if (this.values.has(name)) {
      this.values.set(name, val);
      return;
    }
    if (this.parent && this.parent.has(name)) {
      this.parent.assign(name, val);
      return;
    }
    this.values.set(name, val);
  }

  has(name: string): boolean {
    if (this.values.has(name)) return true;
    return this.parent ? this.parent.has(name) : false;
  }

  get(name: string, line: number): VMValue {
    if (this.values.has(name)) return this.values.get(name)!;
    if (this.parent) return this.parent.get(name, line);
    throw new VMRuntimeError(
      `Nieznana zmienna lub funkcja: '${name}'.`,
      line,
      'Sprawdź pisownię nazwy lub zadeklaruj zmienną przed jej użyciem.'
    );
  }

  /** Captures user-defined variables from current lexical chain for live debugger display. */
  snapshotVisible(): Record<string, string> {
    const out: Record<string, string> = {};
    const chain: Env[] = [];
    let cur: Env | null = this;
    while (cur) {
      chain.push(cur);
      cur = cur.parent;
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      for (const [k, v] of chain[i].values.entries()) {
        if (k.startsWith('__')) continue;
        if (v && typeof v === 'object' && !Array.isArray(v)) continue; // skip namespaces & funcs
        out[k] = formatVal(v);
      }
    }
    return out;
  }
}

function isTruthy(val: VMValue): boolean {
  if (val === null || val === false || val === 0 || val === '') return false;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

function formatVal(val: VMValue): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return `[${val.map(formatVal).join(', ')}]`;
  if (typeof val === 'object') return `[${val.name}]`;
  return String(val);
}

function formatPrintf(args: VMValue[]): string {
  if (args.length === 0) return '';
  let fmt = formatVal(args[0]);
  let argIdx = 1;
  fmt = fmt.replace(/%[dfs]/g, (spec) => {
    if (argIdx >= args.length) return spec;
    const v = args[argIdx++];
    if (spec === '%d') return String(Math.trunc(Number(v) || 0));
    if (spec === '%f') return Number(v || 0).toFixed(2);
    return formatVal(v);
  });
  if (argIdx < args.length) {
    const rest = args.slice(argIdx).map(formatVal).join(' ');
    return `${fmt} ${rest}`.trim();
  }
  return fmt.replace(/\n$/, '');
}

/**
 * Unified canonical method mapping across Python, C, Java, JS, and backwards-compatible aliases.
 */
function normalizeDroneMethod(raw: string): string | null {
  const cleaned = raw.replace(/^drone_/, '').replace(/_/g, '').toLowerCase();
  const map: Record<string, string> = {
    move: 'move',
    forward: 'move',
    step: 'move',
    turnleft: 'turnLeft',
    left: 'turnLeft',
    turnright: 'turnRight',
    right: 'turnRight',
    pickup: 'pickup',
    grab: 'pickup',
    harvest: 'pickup',
    drop: 'drop',
    putdown: 'drop',
    activate: 'activate',
    toggle: 'activate',
    press: 'activate',
    charge: 'charge',
    recharge: 'charge',
    wait: 'wait',
    waitturn: 'wait',
    hover: 'wait',
    scan: 'scan',
    water: 'scan',
    irrigate: 'scan',
    turbomove: 'turboMove',
    turbo: 'turboMove',
    pulsescan: 'pulseScan',
    pulsewater: 'pulseScan',
    magnetpull: 'magnetPull',
    magnet: 'magnetPull',
    solarcharge: 'solarCharge',
    solar: 'solarCharge',
    frontclear: 'frontClear',
    isfrontclear: 'frontClear',
    canmove: 'frontClear',
    leftclear: 'leftClear',
    isleftclear: 'leftClear',
    rightclear: 'rightClear',
    isrightclear: 'rightClear',
    atgoal: 'atGoal',
    isatgoal: 'atGoal',
    onpackage: 'onPackage',
    isonpackage: 'onPackage',
    ondropzone: 'onDropzone',
    isondropzone: 'onDropzone',
    oncharger: 'onCharger',
    isoncharger: 'onCharger',
    onswitch: 'onSwitch',
    isonswitch: 'onSwitch',
    onscanzone: 'onScanZone',
    isonscanzone: 'onScanZone',
    inwind: 'inWind',
    isinwind: 'inWind',
    carrying: 'isCarrying',
    iscarrying: 'isCarrying',
    haspackage: 'isCarrying',
    cargocount: 'cargoCount',
    carriedcount: 'cargoCount',
    packagetype: 'packageType',
    getpackagetype: 'packageType',
    battery: 'getBattery',
    getbattery: 'getBattery',
    gatetimer: 'gateTimer',
    getgatetimer: 'gateTimer',
    laserahead: 'laserAhead',
    islaserahead: 'laserAhead',
    x: 'getX',
    getx: 'getX',
    y: 'getY',
    gety: 'getY',
    dir: 'getDir',
    getdir: 'getDir',
  };
  return map[cleaned] ?? null;
}

export interface VMConfig {
  maxOps?: number;
  maxCallDepth?: number;
}

export class DroneVM {
  private sim: DroneSimulator;
  private globalEnv: Env;
  private activeEnv: Env;
  private ops = 0;
  private readonly maxOps: number;
  private callDepth = 0;
  private readonly maxCallDepth: number;
  private lastLine = 1;

  constructor(sim: DroneSimulator, cfg: VMConfig = {}) {
    this.sim = sim;
    this.maxOps = cfg.maxOps ?? 25000;
    this.maxCallDepth = cfg.maxCallDepth ?? 64;
    this.globalEnv = new Env(null);
    this.activeEnv = this.globalEnv;
    this.globalEnv.define('drone', { __type: 'ns', name: 'drone' });
    this.globalEnv.define('console', { __type: 'ns', name: 'console' });
    this.globalEnv.define('System', { __type: 'ns', name: 'System' });
    this.globalEnv.define('Math', { __type: 'ns', name: 'Math' });

    this.sim.setVariableProvider(() => this.activeEnv.snapshotVisible());
  }

  run(ast: ProgramAST): void {
    for (const stmt of ast.body) {
      if (stmt.kind === 'func_decl') {
        this.execStmt(stmt, this.globalEnv);
      }
    }

    for (const stmt of ast.body) {
      if (this.sim.isTerminated) break;
      if (stmt.kind === 'func_decl') continue;
      this.execStmt(stmt, this.globalEnv);
    }

    if (!this.sim.isTerminated && ast.entryFunction && this.globalEnv.has(ast.entryFunction)) {
      const fn = this.globalEnv.get(ast.entryFunction, 1);
      if (fn && typeof fn === 'object' && !Array.isArray(fn) && fn.__type === 'func') {
        this.invokeUserFunc(fn, [], 1);
      }
    }

    this.sim.finalize(this.lastLine);
  }

  private tick(line: number, env: Env): void {
    this.lastLine = line;
    this.activeEnv = env;
    this.ops++;
    if (this.ops > this.maxOps) {
      throw new VMRuntimeError(
        `Przekroczono limit ${this.maxOps} operacji VM (możliwa nieskończona pętla).`,
        line,
        'Upewnij się, że pętla while zmienia stan (np. wywołuje move() lub wait()), albo zwiększ limit w trybie Sandbox.',
        true
      );
    }
  }

  private execBlock(stmts: Stmt[], env: Env): void {
    for (const stmt of stmts) {
      if (this.sim.isTerminated) return;
      this.execStmt(stmt, env);
    }
  }

  private execStmt(stmt: Stmt, env: Env): void {
    if (this.sim.isTerminated) return;
    this.tick(stmt.line, env);

    switch (stmt.kind) {
      case 'var_decl': {
        const val = this.evalExpr(stmt.value, env);
        env.define(stmt.name, val);
        return;
      }
      case 'assign': {
        const val = this.evalExpr(stmt.value, env);
        env.assign(stmt.name, val);
        return;
      }
      case 'index_assign': {
        const obj = this.evalExpr(stmt.object, env);
        const idx = this.evalExpr(stmt.index, env);
        const val = this.evalExpr(stmt.value, env);
        if (!Array.isArray(obj) || typeof idx !== 'number') {
          throw new VMRuntimeError('Nieprawidłowe przypisanie do tablicy/listy.', stmt.line);
        }
        obj[Math.trunc(idx)] = val;
        return;
      }
      case 'expr_stmt': {
        this.evalExpr(stmt.expr, env);
        return;
      }
      case 'if': {
        for (const br of stmt.branches) {
          this.tick(br.line, env);
          if (isTruthy(this.evalExpr(br.cond, env))) {
            this.execBlock(br.body, new Env(env));
            return;
          }
        }
        if (stmt.elseBody.length > 0) {
          this.execBlock(stmt.elseBody, new Env(env));
        }
        return;
      }
      case 'while': {
        while (!this.sim.isTerminated) {
          this.tick(stmt.line, env);
          if (!isTruthy(this.evalExpr(stmt.cond, env))) break;
          try {
            this.execBlock(stmt.body, new Env(env));
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return;
      }
      case 'for_c': {
        const loopEnv = new Env(env);
        if (stmt.init) this.execStmt(stmt.init, loopEnv);
        while (!this.sim.isTerminated) {
          this.tick(stmt.line, loopEnv);
          if (stmt.cond && !isTruthy(this.evalExpr(stmt.cond, loopEnv))) break;
          try {
            this.execBlock(stmt.body, new Env(loopEnv));
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) {
              if (stmt.update) this.execStmt(stmt.update, loopEnv);
              continue;
            }
            throw sig;
          }
          if (stmt.update) this.execStmt(stmt.update, loopEnv);
        }
        return;
      }
      case 'for_in': {
        const iter = this.evalExpr(stmt.iterable, env);
        if (!Array.isArray(iter)) {
          throw new VMRuntimeError(
            "Pętla 'for ... in' wymaga zakresu range(...) lub listy.",
            stmt.line
          );
        }
        for (const item of iter) {
          if (this.sim.isTerminated) break;
          this.tick(stmt.line, env);
          const loopEnv = new Env(env);
          loopEnv.define(stmt.varName, item);
          try {
            this.execBlock(stmt.body, loopEnv);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return;
      }
      case 'func_decl': {
        const fn: VMFunc = {
          __type: 'func',
          name: stmt.name,
          params: stmt.params,
          body: stmt.body,
          closure: env,
        };
        env.define(stmt.name, fn);
        return;
      }
      case 'return': {
        const val = stmt.value ? this.evalExpr(stmt.value, env) : null;
        throw new ReturnSignal(val);
      }
      case 'break':
        throw new BreakSignal();
      case 'continue':
        throw new ContinueSignal();
    }
  }

  private invokeUserFunc(fn: VMFunc, args: VMValue[], line: number): VMValue {
    if (this.callDepth >= this.maxCallDepth) {
      throw new VMRuntimeError(
        `Przekroczono maksymalną głębokość wywołań (${this.maxCallDepth})!`,
        line,
        'Sprawdź warunek bazowy rekurencji w swojej funkcji.',
        true
      );
    }
    const local = new Env(fn.closure);
    fn.params.forEach((p, idx) => {
      local.define(p, args[idx] ?? null);
    });
    const prevEnv = this.activeEnv;
    this.activeEnv = local;
    this.callDepth++;
    try {
      this.execBlock(fn.body, local);
      return null;
    } catch (sig) {
      if (sig instanceof ReturnSignal) {
        return sig.value;
      }
      throw sig;
    } finally {
      this.callDepth--;
      this.activeEnv = prevEnv;
    }
  }

  private invokeDroneMethod(canonical: string, line: number): VMValue {
    switch (canonical) {
      case 'move':
        this.sim.move(line);
        return null;
      case 'turnLeft':
        this.sim.turnLeft(line);
        return null;
      case 'turnRight':
        this.sim.turnRight(line);
        return null;
      case 'pickup':
        this.sim.pickup(line);
        return null;
      case 'drop':
        this.sim.drop(line);
        return null;
      case 'activate':
        this.sim.activate(line);
        return null;
      case 'charge':
        this.sim.charge(line);
        return null;
      case 'wait':
        this.sim.wait(line);
        return null;
      case 'scan':
        return this.sim.scan(line);
      case 'turboMove':
        this.sim.turboMove(line);
        return null;
      case 'pulseScan':
        return this.sim.pulseScan(line);
      case 'magnetPull':
        return this.sim.magnetPull(line);
      case 'solarCharge':
        this.sim.solarCharge(line);
        return null;
      case 'frontClear':
        return this.sim.frontClear(line);
      case 'leftClear':
        return this.sim.leftClear(line);
      case 'rightClear':
        return this.sim.rightClear(line);
      case 'atGoal':
        return this.sim.atGoal();
      case 'onPackage':
        return this.sim.onPackage();
      case 'onDropzone':
        return this.sim.onDropzone();
      case 'onCharger':
        return this.sim.onCharger();
      case 'onSwitch':
        return this.sim.onSwitch();
      case 'onScanZone':
        return this.sim.onScanZone();
      case 'inWind':
        return this.sim.inWind();
      case 'isCarrying':
        return this.sim.isCarrying();
      case 'cargoCount':
        return this.sim.getCargoCount();
      case 'packageType':
        return this.sim.getPackageType();
      case 'getBattery':
        return this.sim.getBattery();
      case 'gateTimer':
        return this.sim.getGateTimer();
      case 'laserAhead':
        return this.sim.laserAhead(line);
      case 'getX':
        return this.sim.getX();
      case 'getY':
        return this.sim.getY();
      case 'getDir':
        return this.sim.getDirName();
      default:
        throw new VMRuntimeError(`Nieznana komenda drona: '${canonical}'.`, line);
    }
  }

  private evalExpr(expr: Expr, env: Env): VMValue {
    this.tick(expr.line, env);

    switch (expr.kind) {
      case 'number':
        return expr.value;
      case 'string':
        return expr.value;
      case 'boolean':
        return expr.value;
      case 'null':
        return null;
      case 'ident':
        return env.get(expr.name, expr.line);
      case 'array':
        return expr.elements.map((el) => this.evalExpr(el, env));
      case 'index': {
        const obj = this.evalExpr(expr.object, env);
        const idx = this.evalExpr(expr.index, env);
        if ((Array.isArray(obj) || typeof obj === 'string') && typeof idx === 'number') {
          const i = idx < 0 ? obj.length + Math.trunc(idx) : Math.trunc(idx);
          return obj[i] ?? null;
        }
        throw new VMRuntimeError('Nie można indeksować tej wartości.', expr.line);
      }
      case 'member': {
        const obj = this.evalExpr(expr.object, env);
        if (obj && typeof obj === 'object' && !Array.isArray(obj) && obj.__type === 'ns') {
          if (obj.name === 'System' && expr.property === 'out') {
            return { __type: 'ns', name: 'System.out' };
          }
          return { __type: 'ns', name: `${obj.name}.${expr.property}` };
        }
        if ((Array.isArray(obj) || typeof obj === 'string') && expr.property === 'length') {
          return obj.length;
        }
        throw new VMRuntimeError(`Nieznana właściwość '${expr.property}'.`, expr.line);
      }
      case 'unary': {
        const val = this.evalExpr(expr.expr, env);
        if (expr.op === '-') return -(Number(val) || 0);
        if (expr.op === '!' || expr.op === 'not') return !isTruthy(val);
        return null;
      }
      case 'binary': {
        if (expr.op === 'and') {
          const l = this.evalExpr(expr.left, env);
          return isTruthy(l) ? this.evalExpr(expr.right, env) : false;
        }
        if (expr.op === 'or') {
          const l = this.evalExpr(expr.left, env);
          return isTruthy(l) ? l : this.evalExpr(expr.right, env);
        }

        const l = this.evalExpr(expr.left, env);
        const r = this.evalExpr(expr.right, env);

        switch (expr.op) {
          case '+':
            if (typeof l === 'string' || typeof r === 'string') {
              return `${formatVal(l)}${formatVal(r)}`;
            }
            return Number(l) + Number(r);
          case '-':
            return Number(l) - Number(r);
          case '*':
            return Number(l) * Number(r);
          case '/':
            if (Number(r) === 0) throw new VMRuntimeError('Dzielenie przez zero!', expr.line);
            return Number(l) / Number(r);
          case '//':
            if (Number(r) === 0) throw new VMRuntimeError('Dzielenie przez zero!', expr.line);
            return Math.floor(Number(l) / Number(r));
          case '%':
            if (Number(r) === 0) throw new VMRuntimeError('Modulo przez zero!', expr.line);
            return Number(l) % Number(r);
          case '==':
            return l === r;
          case '!=':
            return l !== r;
          case '<':
            return Number(l) < Number(r);
          case '<=':
            return Number(l) <= Number(r);
          case '>':
            return Number(l) > Number(r);
          case '>=':
            return Number(l) >= Number(r);
        }
      }
      case 'call': {
        return this.evalCall(expr.callee, expr.args, env, expr.line);
      }
    }
  }

  private evalCall(callee: Expr, argExprs: Expr[], env: Env, line: number): VMValue {
    if (callee.kind === 'member') {
      const obj = this.evalExpr(callee.object, env);
      const args = argExprs.map((a) => this.evalExpr(a, env));

      if (obj && typeof obj === 'object' && !Array.isArray(obj) && obj.__type === 'ns') {
        if (obj.name === 'drone') {
          const canonical = normalizeDroneMethod(callee.property);
          if (canonical) return this.invokeDroneMethod(canonical, line);
          throw new VMRuntimeError(
            `Dron nie posiada komendy '${callee.property}()'.`,
            line,
            'Wpisz drone. aby zobaczyć listę dostępnych akcji i czujników.'
          );
        }
        if (
          (obj.name === 'console' && (callee.property === 'log' || callee.property === 'info')) ||
          (obj.name === 'System.out' &&
            (callee.property === 'println' || callee.property === 'print'))
        ) {
          this.sim.log(line, args.map(formatVal).join(' '));
          return null;
        }
        if (obj.name === 'Math') {
          if (callee.property === 'abs') return Math.abs(Number(args[0] ?? 0));
          if (callee.property === 'min') return Math.min(...args.map(Number));
          if (callee.property === 'max') return Math.max(...args.map(Number));
          if (callee.property === 'floor') return Math.floor(Number(args[0] ?? 0));
        }
      }

      if (Array.isArray(obj)) {
        if (callee.property === 'append' || callee.property === 'push') {
          obj.push(...args);
          return obj.length;
        }
        if (callee.property === 'pop') {
          return obj.pop() ?? null;
        }
      }

      throw new VMRuntimeError(`Nieznana metoda '${callee.property}()'.`, line);
    }

    if (callee.kind === 'ident') {
      const name = callee.name;
      const args = argExprs.map((a) => this.evalExpr(a, env));

      if (env.has(name)) {
        const fn = env.get(name, line);
        if (fn && typeof fn === 'object' && !Array.isArray(fn) && fn.__type === 'func') {
          return this.invokeUserFunc(fn, args, line);
        }
      }

      if (name === 'print') {
        this.sim.log(line, args.map(formatVal).join(' '));
        return null;
      }
      if (name === 'printf') {
        this.sim.log(line, formatPrintf(args));
        return null;
      }
      if (name === 'range') {
        let start = 0;
        let stop = 0;
        let step = 1;
        if (args.length === 1) {
          stop = Math.trunc(Number(args[0]));
        } else if (args.length >= 2) {
          start = Math.trunc(Number(args[0]));
          stop = Math.trunc(Number(args[1]));
          if (args.length >= 3) step = Math.trunc(Number(args[2]));
        }
        if (step === 0) throw new VMRuntimeError('Krok w range() nie może wynosić 0.', line);
        const out: number[] = [];
        if (step > 0) {
          for (let i = start; i < stop && out.length < 4000; i += step) out.push(i);
        } else {
          for (let i = start; i > stop && out.length < 4000; i += step) out.push(i);
        }
        return out;
      }
      if (name === 'len') {
        const v = args[0];
        if (Array.isArray(v) || typeof v === 'string') return v.length;
        return 0;
      }
      if (name === 'abs') return Math.abs(Number(args[0] ?? 0));
      if (name === 'min') return Math.min(...args.map(Number));
      if (name === 'max') return Math.max(...args.map(Number));
      if (name === 'int') return Math.trunc(Number(args[0] ?? 0));
      if (name === 'str') return formatVal(args[0] ?? '');

      const canonical = normalizeDroneMethod(name);
      if (canonical) {
        return this.invokeDroneMethod(canonical, line);
      }

      throw new VMRuntimeError(
        `Nieznana funkcja: '${name}()'.`,
        line,
        'Sprawdź nazwę w zakładce Komendy lub użyj autouzupełniania (Ctrl+Space).'
      );
    }

    throw new VMRuntimeError('Nie można wywołać tego wyrażenia jako funkcji.', line);
  }
}
