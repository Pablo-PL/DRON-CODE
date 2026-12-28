import { Expr, ParseError, ProgramAST, Stmt } from './ast';

export type CFamilyLang = 'c' | 'java' | 'javascript';

type CTokenType = 'EOF' | 'NUMBER' | 'STRING' | 'IDENT' | 'OP' | 'PUNCT';

interface CToken {
  type: CTokenType;
  value: string;
  line: number;
}

const C_TYPE_KEYWORDS = new Set([
  'int',
  'bool',
  'boolean',
  'float',
  'double',
  'char',
  'void',
  'String',
  'long',
  'short',
  'let',
  'const',
  'var',
]);

const MODIFIER_KEYWORDS = new Set(['public', 'private', 'protected', 'static', 'final']);

function tokenizeCFamily(source: string): CToken[] {
  const tokens: CToken[] = [];
  const src = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let pos = 0;
  let line = 1;

  while (pos < src.length) {
    const ch = src[pos];

    if (ch === '\n') {
      line++;
      pos++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      pos++;
      continue;
    }

    // Preprocessor directives in C (e.g. #include <drone.h>) -> safely ignored
    if (ch === '#') {
      while (pos < src.length && src[pos] !== '\n') pos++;
      continue;
    }

    // Line comment
    if (ch === '/' && src[pos + 1] === '/') {
      while (pos < src.length && src[pos] !== '\n') pos++;
      continue;
    }

    // Block comment
    if (ch === '/' && src[pos + 1] === '*') {
      pos += 2;
      while (pos < src.length && !(src[pos] === '*' && src[pos + 1] === '/')) {
        if (src[pos] === '\n') line++;
        pos++;
      }
      pos += 2;
      continue;
    }

    // Strings / chars
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const startLine = line;
      pos++;
      let str = '';
      let closed = false;
      while (pos < src.length) {
        const c = src[pos++];
        if (c === '\n') line++;
        if (c === '\\' && pos < src.length) {
          const esc = src[pos++];
          if (esc === 'n') str += '\n';
          else if (esc === 't') str += '\t';
          else str += esc;
        } else if (c === quote) {
          closed = true;
          break;
        } else {
          str += c;
        }
      }
      if (!closed) {
        throw new ParseError('Niezamknięty łańcuch znaków.', startLine);
      }
      tokens.push({ type: 'STRING', value: str, line: startLine });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = pos;
      let hasDot = false;
      while (pos < src.length && (/[0-9]/.test(src[pos]) || (src[pos] === '.' && !hasDot))) {
        if (src[pos] === '.') hasDot = true;
        pos++;
      }
      tokens.push({ type: 'NUMBER', value: src.slice(start, pos), line });
      continue;
    }

    // Identifiers
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = pos;
      while (pos < src.length && /[a-zA-Z0-9_$]/.test(src[pos])) {
        pos++;
      }
      tokens.push({ type: 'IDENT', value: src.slice(start, pos), line });
      continue;
    }

    // Three-char operators
    const three = src.slice(pos, pos + 3);
    if (three === '===' || three === '!==') {
      tokens.push({ type: 'OP', value: three, line });
      pos += 3;
      continue;
    }

    // Two-char operators
    const two = src.slice(pos, pos + 2);
    if (['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/='].includes(two)) {
      tokens.push({ type: 'OP', value: two, line });
      pos += 2;
      continue;
    }

    if ('+-*/%<>=!'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch, line });
      pos++;
      continue;
    }

    if ('(){}[].,;:'.includes(ch)) {
      tokens.push({ type: 'PUNCT', value: ch, line });
      pos++;
      continue;
    }

    throw new ParseError(`Nieznany znak: '${ch}'`, line);
  }

  tokens.push({ type: 'EOF', value: '', line });
  return tokens;
}

class CFamilyParser {
  private tokens: CToken[];
  private pos = 0;
  private lang: CFamilyLang;
  private entryFunction?: string;

  constructor(tokens: CToken[], lang: CFamilyLang) {
    this.tokens = tokens;
    this.lang = lang;
  }

  private peek(offset = 0): CToken {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private next(): CToken {
    return this.tokens[this.pos++];
  }

  private match(type: CTokenType, value?: string): boolean {
    const t = this.peek();
    if (t.type !== type) return false;
    if (value !== undefined && t.value !== value) return false;
    this.pos++;
    return true;
  }

  private expect(type: CTokenType, value?: string, msg?: string): CToken {
    const t = this.peek();
    if (t.type !== type || (value !== undefined && t.value !== value)) {
      throw new ParseError(
        msg ?? `Oczekiwano '${value ?? type}', znaleziono '${t.value || t.type}'.`,
        t.line
      );
    }
    return this.next();
  }

  private consumeOptionalSemi(): void {
    if (this.lang === 'javascript') {
      this.match('PUNCT', ';');
    } else {
      // Be slightly forgiving if at EOF/}, otherwise accept ';'
      if (this.peek().value === ';') {
        this.next();
      } else if (this.peek().type !== 'EOF' && this.peek().value !== '}') {
        throw new ParseError("Oczekiwano średnika ';' na końcu instrukcji.", this.peek().line);
      }
    }
  }

  parse(): ProgramAST {
    const body: Stmt[] = [];
    while (this.peek().type !== 'EOF') {
      // Skip optional `import ...;` or `package ...;` in Java
      if (
        this.lang === 'java' &&
        this.peek().type === 'IDENT' &&
        (this.peek().value === 'import' || this.peek().value === 'package')
      ) {
        while (this.peek().type !== 'EOF' && this.peek().value !== ';') this.next();
        this.match('PUNCT', ';');
        continue;
      }

      // Skip optional Java class wrapper: `public class Mission { ... }`
      const saved = this.pos;
      while (this.peek().type === 'IDENT' && MODIFIER_KEYWORDS.has(this.peek().value)) {
        this.next();
      }
      if (this.peek().type === 'IDENT' && this.peek().value === 'class') {
        this.next();
        this.expect('IDENT', undefined, "Oczekiwano nazwy klasy po 'class'.");
        this.expect('PUNCT', '{', "Oczekiwano '{' otwierającego klasę.");
        while (this.peek().type !== 'EOF' && this.peek().value !== '}') {
          const memberStmts = this.parseTopOrMember();
          body.push(...memberStmts);
        }
        this.expect('PUNCT', '}', "Oczekiwano '}' zamykającego klasę.");
        continue;
      }
      this.pos = saved;

      body.push(...this.parseTopOrMember());
    }

    // If user wrote `main()` or `run()` function (standard in C/Java), mark it as entry point
    const hasMain = body.some((s) => s.kind === 'func_decl' && s.name === 'main');
    const hasRun = body.some((s) => s.kind === 'func_decl' && s.name === 'run');
    const hasTopExec = body.some((s) => s.kind !== 'func_decl' && s.kind !== 'var_decl');
    if (!hasTopExec) {
      if (hasMain) this.entryFunction = 'main';
      else if (hasRun) this.entryFunction = 'run';
    }

    return { body, entryFunction: this.entryFunction };
  }

  private parseTopOrMember(): Stmt[] {
    // Strip modifiers like `public static`
    const saved = this.pos;
    while (this.peek().type === 'IDENT' && MODIFIER_KEYWORDS.has(this.peek().value)) {
      this.next();
    }

    // JS `function name(...) { ... }`
    if (this.peek().type === 'IDENT' && this.peek().value === 'function') {
      return [this.parseJsFunction()];
    }

    // C / Java typed function declaration: `void foo(int n) { ... }` or `int main() { ... }`
    if (this.isTypedFunctionAhead()) {
      return [this.parseTypedFunction()];
    }

    this.pos = saved;
    const stmt = this.parseStatement();
    return stmt ? [stmt] : [];
  }

  private isTypedFunctionAhead(): boolean {
    let idx = 0;
    const t0 = this.peek(idx);
    if (t0.type !== 'IDENT' || !C_TYPE_KEYWORDS.has(t0.value)) return false;
    idx++;
    // Optional pointer `*` or array `[]` on return type
    while (this.peek(idx).value === '*') idx++;
    if (this.peek(idx).value === '[' && this.peek(idx + 1).value === ']') idx += 2;
    const nameTok = this.peek(idx);
    if (nameTok.type !== 'IDENT') return false;
    return this.peek(idx + 1).value === '(';
  }

  private parseJsFunction(): Stmt {
    const start = this.expect('IDENT', 'function');
    const name = this.expect('IDENT', undefined, "Oczekiwano nazwy funkcji po 'function'.");
    const params = this.parseParamList(false);
    const body = this.parseBlock();
    return { kind: 'func_decl', name: name.value, params, body, line: start.line };
  }

  private parseTypedFunction(): Stmt {
    const start = this.next(); // return type
    while (this.peek().value === '*') this.next();
    if (this.peek().value === '[' && this.peek(1).value === ']') {
      this.next();
      this.next();
    }
    const name = this.expect('IDENT', undefined, 'Oczekiwano nazwy funkcji.');
    const params = this.parseParamList(true);
    const body = this.parseBlock();
    return { kind: 'func_decl', name: name.value, params, body, line: start.line };
  }

  private parseParamList(typed: boolean): string[] {
    this.expect('PUNCT', '(', "Oczekiwano '(' po nazwie funkcji.");
    const params: string[] = [];
    if (!this.match('PUNCT', ')')) {
      // Handle C `void` empty parameter list: `int main(void)`
      if (typed && this.peek().value === 'void' && this.peek(1).value === ')') {
        this.next();
        this.expect('PUNCT', ')');
        return params;
      }
      do {
        if (typed) {
          // Consume type name + optional `*` or `[]`
          this.expect('IDENT', undefined, 'Oczekiwano typu parametru.');
          while (this.peek().value === '*') this.next();
          if (this.peek().value === '[' && this.peek(1).value === ']') {
            this.next();
            this.next();
          }
        }
        const p = this.expect('IDENT', undefined, 'Oczekiwano nazwy parametru.');
        // Optional trailing `[]` like `String args[]`
        if (this.peek().value === '[' && this.peek(1).value === ']') {
          this.next();
          this.next();
        }
        params.push(p.value);
      } while (this.match('PUNCT', ','));
      this.expect('PUNCT', ')', "Oczekiwano ')' po parametrach.");
    }
    return params;
  }

  private parseBlock(): Stmt[] {
    this.expect('PUNCT', '{', "Oczekiwano '{' otwierającego blok.");
    const stmts: Stmt[] = [];
    while (this.peek().type !== 'EOF' && this.peek().value !== '}') {
      const s = this.parseStatement();
      if (s) stmts.push(s);
    }
    this.expect('PUNCT', '}', "Oczekiwano '}' zamykającego blok.");
    return stmts;
  }

  private parseStatementOrBlock(): Stmt[] {
    if (this.peek().value === '{') {
      return this.parseBlock();
    }
    const single = this.parseStatement();
    return single ? [single] : [];
  }

  private parseStatement(): Stmt | null {
    const tok = this.peek();

    if (tok.value === ';') {
      this.next();
      return null;
    }

    if (tok.type === 'IDENT') {
      if (tok.value === 'if') return this.parseIf();
      if (tok.value === 'while') return this.parseWhile();
      if (tok.value === 'for') return this.parseFor();
      if (tok.value === 'function') return this.parseJsFunction();
      if (tok.value === 'return') {
        this.next();
        let value: Expr | null = null;
        if (this.peek().value !== ';' && this.peek().value !== '}') {
          value = this.parseExpr();
        }
        this.consumeOptionalSemi();
        return { kind: 'return', value, line: tok.line };
      }
      if (tok.value === 'break') {
        this.next();
        this.consumeOptionalSemi();
        return { kind: 'break', line: tok.line };
      }
      if (tok.value === 'continue') {
        this.next();
        this.consumeOptionalSemi();
        return { kind: 'continue', line: tok.line };
      }

      // Variable declaration (`int x = 0;`, `let i = 0;`, `boolean ok = true;`)
      if (C_TYPE_KEYWORDS.has(tok.value) && tok.value !== 'void') {
        const stmt = this.parseVarDecl();
        this.consumeOptionalSemi();
        return stmt;
      }
    }

    const stmt = this.parseSimpleAssignOrExpr();
    this.consumeOptionalSemi();
    return stmt;
  }

  private parseVarDecl(): Stmt {
    const start = this.next(); // type / let / const / var
    while (this.peek().value === '*') this.next();
    if (this.peek().value === '[' && this.peek(1).value === ']') {
      this.next();
      this.next();
    }
    const nameTok = this.expect('IDENT', undefined, 'Oczekiwano nazwy zmiennej.');
    let value: Expr = { kind: 'number', value: 0, line: start.line };
    if (this.match('OP', '=')) {
      value = this.parseExpr();
    }
    return { kind: 'var_decl', name: nameTok.value, value, line: start.line };
  }

  private parseSimpleAssignOrExpr(): Stmt {
    const start = this.peek();

    // Prefix ++i / --i
    if (start.type === 'OP' && (start.value === '++' || start.value === '--')) {
      const op = this.next().value;
      const ident = this.expect('IDENT', undefined, `Oczekiwano zmiennej po '${op}'.`);
      return {
        kind: 'assign',
        name: ident.value,
        value: {
          kind: 'binary',
          op: op === '++' ? '+' : '-',
          left: { kind: 'ident', name: ident.value, line: start.line },
          right: { kind: 'number', value: 1, line: start.line },
          line: start.line,
        },
        line: start.line,
      };
    }

    const expr = this.parseExpr();
    const nextTok = this.peek();

    // Postfix i++ / i--
    if (nextTok.type === 'OP' && (nextTok.value === '++' || nextTok.value === '--')) {
      const op = this.next().value;
      if (expr.kind !== 'ident') {
        throw new ParseError(`Operator '${op}' wymaga nazwy zmiennej.`, nextTok.line);
      }
      return {
        kind: 'assign',
        name: expr.name,
        value: {
          kind: 'binary',
          op: op === '++' ? '+' : '-',
          left: expr,
          right: { kind: 'number', value: 1, line: nextTok.line },
          line: nextTok.line,
        },
        line: start.line,
      };
    }

    // Assignment or compound assignment
    if (nextTok.type === 'OP' && ['=', '+=', '-=', '*=', '/='].includes(nextTok.value)) {
      const op = this.next().value;
      const rhs = this.parseExpr();
      const finalValue: Expr =
        op === '='
          ? rhs
          : {
              kind: 'binary',
              op: op[0] as '+' | '-' | '*' | '/',
              left: expr,
              right: rhs,
              line: start.line,
            };
      if (expr.kind === 'ident') {
        return { kind: 'assign', name: expr.name, value: finalValue, line: start.line };
      }
      if (expr.kind === 'index') {
        return {
          kind: 'index_assign',
          object: expr.object,
          index: expr.index,
          value: finalValue,
          line: start.line,
        };
      }
      throw new ParseError('Nieprawidłowy cel przypisania.', start.line);
    }

    return { kind: 'expr_stmt', expr, line: start.line };
  }

  private parseIf(): Stmt {
    const start = this.expect('IDENT', 'if');
    const branches: { cond: Expr; body: Stmt[]; line: number }[] = [];

    this.expect('PUNCT', '(', "Oczekiwano '(' po 'if'.");
    const cond = this.parseExpr();
    this.expect('PUNCT', ')', "Oczekiwano ')' po warunku if.");
    const body = this.parseStatementOrBlock();
    branches.push({ cond, body, line: start.line });

    let elseBody: Stmt[] = [];
    while (this.peek().type === 'IDENT' && this.peek().value === 'else') {
      this.next();
      if (this.peek().type === 'IDENT' && this.peek().value === 'if') {
        const ei = this.next();
        this.expect('PUNCT', '(', "Oczekiwano '(' po 'else if'.");
        const eiCond = this.parseExpr();
        this.expect('PUNCT', ')', "Oczekiwano ')' po warunku else if.");
        const eiBody = this.parseStatementOrBlock();
        branches.push({ cond: eiCond, body: eiBody, line: ei.line });
      } else {
        elseBody = this.parseStatementOrBlock();
        break;
      }
    }

    return { kind: 'if', branches, elseBody, line: start.line };
  }

  private parseWhile(): Stmt {
    const start = this.expect('IDENT', 'while');
    this.expect('PUNCT', '(', "Oczekiwano '(' po 'while'.");
    const cond = this.parseExpr();
    this.expect('PUNCT', ')', "Oczekiwano ')' po warunku while.");
    const body = this.parseStatementOrBlock();
    return { kind: 'while', cond, body, line: start.line };
  }

  private parseFor(): Stmt {
    const start = this.expect('IDENT', 'for');
    this.expect('PUNCT', '(', "Oczekiwano '(' po 'for'.");

    let init: Stmt | null = null;
    if (this.peek().value !== ';') {
      if (this.peek().type === 'IDENT' && C_TYPE_KEYWORDS.has(this.peek().value)) {
        init = this.parseVarDecl();
      } else {
        init = this.parseSimpleAssignOrExpr();
      }
    }
    this.expect('PUNCT', ';', "Oczekiwano pierwszego ';' w pętli for.");

    let cond: Expr | null = null;
    if (this.peek().value !== ';') {
      cond = this.parseExpr();
    }
    this.expect('PUNCT', ';', "Oczekiwano drugiego ';' w pętli for.");

    let update: Stmt | null = null;
    if (this.peek().value !== ')') {
      update = this.parseSimpleAssignOrExpr();
    }
    this.expect('PUNCT', ')', "Oczekiwano ')' kończącego nagłówek for.");

    const body = this.parseStatementOrBlock();
    return { kind: 'for_c', init, cond, update, body, line: start.line };
  }

  private parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.peek().type === 'OP' && this.peek().value === '||') {
      const tok = this.next();
      const right = this.parseAnd();
      left = { kind: 'binary', op: 'or', left, right, line: tok.line };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseEquality();
    while (this.peek().type === 'OP' && this.peek().value === '&&') {
      const tok = this.next();
      const right = this.parseEquality();
      left = { kind: 'binary', op: 'and', left, right, line: tok.line };
    }
    return left;
  }

  private parseEquality(): Expr {
    let left = this.parseRelational();
    while (
      this.peek().type === 'OP' &&
      ['==', '!=', '===', '!=='].includes(this.peek().value)
    ) {
      const tok = this.next();
      const right = this.parseRelational();
      const op = tok.value.startsWith('=') ? '==' : '!=';
      left = { kind: 'binary', op, left, right, line: tok.line };
    }
    return left;
  }

  private parseRelational(): Expr {
    let left = this.parseAdditive();
    while (this.peek().type === 'OP' && ['<', '<=', '>', '>='].includes(this.peek().value)) {
      const tok = this.next();
      const right = this.parseAdditive();
      left = {
        kind: 'binary',
        op: tok.value as '<' | '<=' | '>' | '>=',
        left,
        right,
        line: tok.line,
      };
    }
    return left;
  }

  private parseAdditive(): Expr {
    let left = this.parseMultiplicative();
    while (this.peek().type === 'OP' && (this.peek().value === '+' || this.peek().value === '-')) {
      const tok = this.next();
      const right = this.parseMultiplicative();
      left = { kind: 'binary', op: tok.value as '+' | '-', left, right, line: tok.line };
    }
    return left;
  }

  private parseMultiplicative(): Expr {
    let left = this.parseUnary();
    while (this.peek().type === 'OP' && ['*', '/', '%'].includes(this.peek().value)) {
      const tok = this.next();
      const right = this.parseUnary();
      left = { kind: 'binary', op: tok.value as '*' | '/' | '%', left, right, line: tok.line };
    }
    return left;
  }

  private parseUnary(): Expr {
    if (this.peek().type === 'OP' && (this.peek().value === '-' || this.peek().value === '!')) {
      const tok = this.next();
      return {
        kind: 'unary',
        op: tok.value as '-' | '!',
        expr: this.parseUnary(),
        line: tok.line,
      };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match('PUNCT', '.')) {
        const prop = this.expect('IDENT', undefined, "Oczekiwano nazwy metody/pola po '.'.");
        expr = { kind: 'member', object: expr, property: prop.value, line: prop.line };
      } else if (this.match('PUNCT', '(')) {
        const args: Expr[] = [];
        if (!this.match('PUNCT', ')')) {
          do {
            args.push(this.parseExpr());
          } while (this.match('PUNCT', ','));
          this.expect('PUNCT', ')', "Oczekiwano ')' po argumentach wywołania.");
        }
        expr = { kind: 'call', callee: expr, args, line: expr.line };
      } else if (this.match('PUNCT', '[')) {
        const idx = this.parseExpr();
        this.expect('PUNCT', ']', "Oczekiwano ']' po indeksie.");
        expr = { kind: 'index', object: expr, index: idx, line: expr.line };
      } else {
        break;
      }
    }
    return expr;
  }

  private parsePrimary(): Expr {
    const tok = this.peek();

    if (tok.type === 'NUMBER') {
      this.next();
      return { kind: 'number', value: Number(tok.value), line: tok.line };
    }
    if (tok.type === 'STRING') {
      this.next();
      return { kind: 'string', value: tok.value, line: tok.line };
    }
    if (tok.type === 'IDENT' && (tok.value === 'true' || tok.value === 'false')) {
      this.next();
      return { kind: 'boolean', value: tok.value === 'true', line: tok.line };
    }
    if (tok.type === 'IDENT' && tok.value === 'null') {
      this.next();
      return { kind: 'null', line: tok.line };
    }
    if (tok.type === 'IDENT') {
      this.next();
      return { kind: 'ident', name: tok.value, line: tok.line };
    }
    if (this.match('PUNCT', '(')) {
      const inner = this.parseExpr();
      this.expect('PUNCT', ')', "Oczekiwano ')'.");
      return inner;
    }
    if (this.match('PUNCT', '[')) {
      const elements: Expr[] = [];
      if (!this.match('PUNCT', ']')) {
        do {
          elements.push(this.parseExpr());
        } while (this.match('PUNCT', ','));
        this.expect('PUNCT', ']', "Oczekiwano ']'.");
      }
      return { kind: 'array', elements, line: tok.line };
    }

    throw new ParseError(
      `Nieoczekiwany element w wyrażeniu: '${tok.value || tok.type}'.`,
      tok.line
    );
  }
}

export function parseCFamily(source: string, lang: CFamilyLang): ProgramAST {
  const tokens = tokenizeCFamily(source);
  return new CFamilyParser(tokens, lang).parse();
}
