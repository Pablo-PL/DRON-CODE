export type Expr =
  | { kind: 'number'; value: number; line: number }
  | { kind: 'string'; value: string; line: number }
  | { kind: 'boolean'; value: boolean; line: number }
  | { kind: 'null'; line: number }
  | { kind: 'ident'; name: string; line: number }
  | { kind: 'array'; elements: Expr[]; line: number }
  | { kind: 'index'; object: Expr; index: Expr; line: number }
  | { kind: 'member'; object: Expr; property: string; line: number }
  | { kind: 'unary'; op: '-' | '!' | 'not'; expr: Expr; line: number }
  | {
      kind: 'binary';
      op:
        | '+'
        | '-'
        | '*'
        | '/'
        | '//'
        | '%'
        | '=='
        | '!='
        | '<'
        | '<='
        | '>'
        | '>='
        | 'and'
        | 'or';
      left: Expr;
      right: Expr;
      line: number;
    }
  | { kind: 'call'; callee: Expr; args: Expr[]; line: number };

export type Stmt =
  | { kind: 'var_decl'; name: string; value: Expr; line: number }
  | { kind: 'assign'; name: string; value: Expr; line: number }
  | { kind: 'index_assign'; object: Expr; index: Expr; value: Expr; line: number }
  | { kind: 'expr_stmt'; expr: Expr; line: number }
  | {
      kind: 'if';
      branches: { cond: Expr; body: Stmt[]; line: number }[];
      elseBody: Stmt[];
      line: number;
    }
  | { kind: 'while'; cond: Expr; body: Stmt[]; line: number }
  | {
      kind: 'for_c';
      init: Stmt | null;
      cond: Expr | null;
      update: Stmt | null;
      body: Stmt[];
      line: number;
    }
  | { kind: 'for_in'; varName: string; iterable: Expr; body: Stmt[]; line: number }
  | { kind: 'func_decl'; name: string; params: string[]; body: Stmt[]; line: number }
  | { kind: 'return'; value: Expr | null; line: number }
  | { kind: 'break'; line: number }
  | { kind: 'continue'; line: number };

export interface ProgramAST {
  body: Stmt[];
  entryFunction?: string;
}

export class ParseError extends Error {
  line: number;
  constructor(message: string, line: number) {
    super(message);
    this.name = 'ParseError';
    this.line = line;
  }
}
