import { Expr, ParseError, ProgramAST, Stmt } from './ast';

type PyTokenType =
  | 'NEWLINE'
  | 'INDENT'
  | 'DEDENT'
  | 'EOF'
  | 'NUMBER'
  | 'STRING'
  | 'IDENT'
  | 'KEYWORD'
  | 'OP'
  | 'PUNCT';

interface PyToken {
  type: PyTokenType;
  value: string;
  line: number;
}

const PY_KEYWORDS = new Set([
  'if',
  'elif',
  'else',
  'while',
  'for',
  'in',
  'def',
  'return',
  'break',
  'continue',
  'pass',
  'and',
  'or',
  'not',
  'True',
  'False',
  'None',
]);

function tokenizePython(source: string): PyToken[] {
  const tokens: PyToken[] = [];
  const rawLines = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const indentStack = [0];
  let bracketDepth = 0;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const lineNum = lineIdx + 1;
    const rawLine = rawLines[lineIdx];

    // Measure leading spaces (tab = 4 spaces)
    let pos = 0;
    let indent = 0;
    while (pos < rawLine.length && (rawLine[pos] === ' ' || rawLine[pos] === '\t')) {
      indent += rawLine[pos] === '\t' ? 4 : 1;
      pos++;
    }

    // Blank or comment-only line
    if (pos >= rawLine.length || rawLine[pos] === '#') {
      continue;
    }

    // Handle indentation only outside brackets
    if (bracketDepth === 0) {
      const currentIndent = indentStack[indentStack.length - 1];
      if (indent > currentIndent) {
        indentStack.push(indent);
        tokens.push({ type: 'INDENT', value: '', line: lineNum });
      } else if (indent < currentIndent) {
        while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
          indentStack.pop();
          tokens.push({ type: 'DEDENT', value: '', line: lineNum });
        }
        if (indent !== indentStack[indentStack.length - 1]) {
          throw new ParseError('Niespójne wcięcie kodu (IndentationError).', lineNum);
        }
      }
    }

    while (pos < rawLine.length) {
      const ch = rawLine[pos];

      if (ch === ' ' || ch === '\t') {
        pos++;
        continue;
      }
      if (ch === '#') {
        break;
      }

      // Strings
      if (ch === '"' || ch === "'") {
        const quote = ch;
        pos++;
        let str = '';
        let closed = false;
        while (pos < rawLine.length) {
          const c = rawLine[pos++];
          if (c === '\\' && pos < rawLine.length) {
            const esc = rawLine[pos++];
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
          throw new ParseError('Niezamknięty łańcuch znaków.', lineNum);
        }
        tokens.push({ type: 'STRING', value: str, line: lineNum });
        continue;
      }

      // Numbers
      if (/[0-9]/.test(ch)) {
        const start = pos;
        let hasDot = false;
        while (pos < rawLine.length && (/[0-9]/.test(rawLine[pos]) || (rawLine[pos] === '.' && !hasDot))) {
          if (rawLine[pos] === '.') hasDot = true;
          pos++;
        }
        tokens.push({ type: 'NUMBER', value: rawLine.slice(start, pos), line: lineNum });
        continue;
      }

      // Identifiers & keywords
      if (/[a-zA-Z_]/.test(ch)) {
        const start = pos;
        while (pos < rawLine.length && /[a-zA-Z0-9_]/.test(rawLine[pos])) {
          pos++;
        }
        const word = rawLine.slice(start, pos);
        tokens.push({
          type: PY_KEYWORDS.has(word) ? 'KEYWORD' : 'IDENT',
          value: word,
          line: lineNum,
        });
        continue;
      }

      // Two-char operators
      const two = rawLine.slice(pos, pos + 2);
      if (['==', '!=', '<=', '>=', '//', '+=', '-=', '*=', '/='].includes(two)) {
        tokens.push({ type: 'OP', value: two, line: lineNum });
        pos += 2;
        continue;
      }

      // Single-char operators & punctuation
      if ('+-*/%<>=!'.includes(ch)) {
        tokens.push({ type: 'OP', value: ch, line: lineNum });
        pos++;
        continue;
      }
      if ('()[],.:'.includes(ch)) {
        if (ch === '(' || ch === '[') bracketDepth++;
        if (ch === ')' || ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
        tokens.push({ type: 'PUNCT', value: ch, line: lineNum });
        pos++;
        continue;
      }

      throw new ParseError(`Nieznany znak w Pythonie: '${ch}'`, lineNum);
    }

    if (bracketDepth === 0) {
      tokens.push({ type: 'NEWLINE', value: '\n', line: lineNum });
    }
  }

  const endLine = Math.max(1, rawLines.length);
  while (indentStack.length > 1) {
    indentStack.pop();
    tokens.push({ type: 'DEDENT', value: '', line: endLine });
  }
  tokens.push({ type: 'EOF', value: '', line: endLine });
  return tokens;
}

class PythonParser {
  private tokens: PyToken[];
  private pos = 0;

  constructor(tokens: PyToken[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): PyToken {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private next(): PyToken {
    return this.tokens[this.pos++];
  }

  private match(type: PyTokenType, value?: string): boolean {
    const t = this.peek();
    if (t.type !== type) return false;
    if (value !== undefined && t.value !== value) return false;
    this.pos++;
    return true;
  }

  private expect(type: PyTokenType, value?: string, msg?: string): PyToken {
    const t = this.peek();
    if (t.type !== type || (value !== undefined && t.value !== value)) {
      throw new ParseError(
        msg ?? `Oczekiwano '${value ?? type}', znaleziono '${t.value || t.type}'.`,
        t.line
      );
    }
    return this.next();
  }

  private skipNewlines(): void {
    while (this.peek().type === 'NEWLINE') {
      this.next();
    }
  }

  parse(): ProgramAST {
    const body: Stmt[] = [];
    this.skipNewlines();
    while (this.peek().type !== 'EOF') {
      const stmt = this.parseStatement();
      if (stmt) body.push(stmt);
      this.skipNewlines();
    }
    return { body };
  }

  private parseBlock(): Stmt[] {
    this.expect('PUNCT', ':', "Oczekiwano dwukropka ':' przed blokiem.");
    this.expect('NEWLINE', undefined, 'Oczekiwano nowej linii po dwukropku.');
    this.expect('INDENT', undefined, 'Oczekiwano wcięcia w nowym bloku kodu.');
    const stmts: Stmt[] = [];
    this.skipNewlines();
    while (this.peek().type !== 'DEDENT' && this.peek().type !== 'EOF') {
      const stmt = this.parseStatement();
      if (stmt) stmts.push(stmt);
      this.skipNewlines();
    }
    this.expect('DEDENT', undefined, 'Oczekiwano zakończenia bloku.');
    return stmts;
  }

  private parseStatement(): Stmt | null {
    const tok = this.peek();

    if (tok.type === 'KEYWORD') {
      if (tok.value === 'if') return this.parseIf();
      if (tok.value === 'while') return this.parseWhile();
      if (tok.value === 'for') return this.parseFor();
      if (tok.value === 'def') return this.parseDef();
      if (tok.value === 'return') {
        this.next();
        let value: Expr | null = null;
        if (this.peek().type !== 'NEWLINE' && this.peek().type !== 'EOF') {
          value = this.parseExpr();
        }
        this.consumeLineEnd();
        return { kind: 'return', value, line: tok.line };
      }
      if (tok.value === 'break') {
        this.next();
        this.consumeLineEnd();
        return { kind: 'break', line: tok.line };
      }
      if (tok.value === 'continue') {
        this.next();
        this.consumeLineEnd();
        return { kind: 'continue', line: tok.line };
      }
      if (tok.value === 'pass') {
        this.next();
        this.consumeLineEnd();
        return null;
      }
    }

    const expr = this.parseExpr();
    const nextTok = this.peek();

    // Assignment or augmented assignment
    if (nextTok.type === 'OP' && ['=', '+=', '-=', '*=', '/='].includes(nextTok.value)) {
      const op = this.next().value;
      const rhs = this.parseExpr();
      this.consumeLineEnd();

      const finalValue: Expr =
        op === '='
          ? rhs
          : {
              kind: 'binary',
              op: op[0] as '+' | '-' | '*' | '/',
              left: expr,
              right: rhs,
              line: tok.line,
            };

      if (expr.kind === 'ident') {
        return { kind: 'assign', name: expr.name, value: finalValue, line: tok.line };
      }
      if (expr.kind === 'index') {
        return {
          kind: 'index_assign',
          object: expr.object,
          index: expr.index,
          value: finalValue,
          line: tok.line,
        };
      }
      throw new ParseError('Nieprawidłowy cel przypisania.', tok.line);
    }

    this.consumeLineEnd();
    return { kind: 'expr_stmt', expr, line: tok.line };
  }

  private consumeLineEnd(): void {
    if (this.peek().type === 'NEWLINE') {
      this.next();
    } else if (this.peek().type !== 'EOF' && this.peek().type !== 'DEDENT') {
      throw new ParseError(`Nieoczekiwany token '${this.peek().value}' na końcu instrukcji.`, this.peek().line);
    }
  }

  private parseIf(): Stmt {
    const start = this.expect('KEYWORD', 'if');
    const branches: { cond: Expr; body: Stmt[]; line: number }[] = [];
    const cond = this.parseExpr();
    const body = this.parseBlock();
    branches.push({ cond, body, line: start.line });

    this.skipNewlines();
    while (this.peek().type === 'KEYWORD' && this.peek().value === 'elif') {
      const elifTok = this.next();
      const elifCond = this.parseExpr();
      const elifBody = this.parseBlock();
      branches.push({ cond: elifCond, body: elifBody, line: elifTok.line });
      this.skipNewlines();
    }

    let elseBody: Stmt[] = [];
    if (this.peek().type === 'KEYWORD' && this.peek().value === 'else') {
      this.next();
      elseBody = this.parseBlock();
    }

    return { kind: 'if', branches, elseBody, line: start.line };
  }

  private parseWhile(): Stmt {
    const start = this.expect('KEYWORD', 'while');
    const cond = this.parseExpr();
    const body = this.parseBlock();
    return { kind: 'while', cond, body, line: start.line };
  }

  private parseFor(): Stmt {
    const start = this.expect('KEYWORD', 'for');
    const varTok = this.expect('IDENT', undefined, "Oczekiwano nazwy zmiennej po 'for'.");
    this.expect('KEYWORD', 'in', "Oczekiwano słowa kluczowego 'in' w pętli for.");
    const iterable = this.parseExpr();
    const body = this.parseBlock();
    return { kind: 'for_in', varName: varTok.value, iterable, body, line: start.line };
  }

  private parseDef(): Stmt {
    const start = this.expect('KEYWORD', 'def');
    const nameTok = this.expect('IDENT', undefined, "Oczekiwano nazwy funkcji po 'def'.");
    this.expect('PUNCT', '(', "Oczekiwano '(' po nazwie funkcji.");
    const params: string[] = [];
    if (!this.match('PUNCT', ')')) {
      do {
        const param = this.expect('IDENT', undefined, 'Oczekiwano nazwy parametru.');
        params.push(param.value);
      } while (this.match('PUNCT', ','));
      this.expect('PUNCT', ')', "Oczekiwano ')' po parametrach funkcji.");
    }
    const body = this.parseBlock();
    return { kind: 'func_decl', name: nameTok.value, params, body, line: start.line };
  }

  private parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.peek().type === 'KEYWORD' && this.peek().value === 'or') {
      const tok = this.next();
      const right = this.parseAnd();
      left = { kind: 'binary', op: 'or', left, right, line: tok.line };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.peek().type === 'KEYWORD' && this.peek().value === 'and') {
      const tok = this.next();
      const right = this.parseNot();
      left = { kind: 'binary', op: 'and', left, right, line: tok.line };
    }
    return left;
  }

  private parseNot(): Expr {
    if (this.peek().type === 'KEYWORD' && this.peek().value === 'not') {
      const tok = this.next();
      return { kind: 'unary', op: 'not', expr: this.parseNot(), line: tok.line };
    }
    return this.parseComparison();
  }

  private parseComparison(): Expr {
    let left = this.parseAdditive();
    while (
      this.peek().type === 'OP' &&
      ['==', '!=', '<', '<=', '>', '>='].includes(this.peek().value)
    ) {
      const tok = this.next();
      const right = this.parseAdditive();
      left = {
        kind: 'binary',
        op: tok.value as '==' | '!=' | '<' | '<=' | '>' | '>=',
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
      left = {
        kind: 'binary',
        op: tok.value as '+' | '-',
        left,
        right,
        line: tok.line,
      };
    }
    return left;
  }

  private parseMultiplicative(): Expr {
    let left = this.parseUnary();
    while (
      this.peek().type === 'OP' &&
      ['*', '/', '//', '%'].includes(this.peek().value)
    ) {
      const tok = this.next();
      const right = this.parseUnary();
      left = {
        kind: 'binary',
        op: tok.value as '*' | '/' | '//' | '%',
        left,
        right,
        line: tok.line,
      };
    }
    return left;
  }

  private parseUnary(): Expr {
    if (this.peek().type === 'OP' && this.peek().value === '-') {
      const tok = this.next();
      return { kind: 'unary', op: '-', expr: this.parseUnary(), line: tok.line };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match('PUNCT', '.')) {
        const prop = this.expect('IDENT', undefined, "Oczekiwano nazwy właściwości po '.'.");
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
    if (tok.type === 'KEYWORD' && (tok.value === 'True' || tok.value === 'False')) {
      this.next();
      return { kind: 'boolean', value: tok.value === 'True', line: tok.line };
    }
    if (tok.type === 'KEYWORD' && tok.value === 'None') {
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

export function parsePython(source: string): ProgramAST {
  const tokens = tokenizePython(source);
  return new PythonParser(tokens).parse();
}
