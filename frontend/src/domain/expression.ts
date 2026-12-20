// Sandboxed arithmetic for optional asset-type formulas (db-schema.md "Formulas").
//
// A small recursive-descent parser that builds a tree and evaluates it by walking
// it. It never generates code: no eval(), no new Function() (both are also blocked
// by the app's Content Security Policy). Only numbers, named variables from the
// given scope, + - * / % ^, parentheses, unary minus, comparisons, `and`/`or`/`not`,
// `if … then … else …`, and a fixed set of math functions are allowed. There is
// no property access, no strings, no assignment and no user-defined functions.
//
// Grammar:
//   expr    := 'if' expr 'then' expr 'else' expr | or
//   or      := and ('or' and)*
//   and     := not ('and' not)*
//   not     := 'not' not | cmp
//   cmp     := add (('<' | '<=' | '>' | '>=' | '==' | '!=') add)?
//   add     := mul (('+' | '-') mul)*
//   mul     := unary (('*' | '/' | '%') unary)*
//   unary   := '-' unary | '+' unary | pow
//   pow     := atom ('^' unary)?
//   atom    := number | name | name '(' args ')' | '(' expr ')'

export class ExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpressionError';
  }
}

type Node =
  | { t: 'num'; v: number }
  | { t: 'var'; name: string }
  | { t: 'un'; op: '-' | 'not'; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'if'; c: Node; a: Node; b: Node }
  | { t: 'call'; fn: string; args: Node[] };

const FUNCTIONS: Readonly<Record<string, { min: number; max: number; fn: (...a: number[]) => number }>> = {
  abs: { min: 1, max: 1, fn: Math.abs },
  min: { min: 1, max: 16, fn: Math.min },
  max: { min: 1, max: 16, fn: Math.max },
  round: { min: 1, max: 2, fn: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d },
  floor: { min: 1, max: 1, fn: Math.floor },
  ceil: { min: 1, max: 1, fn: Math.ceil },
  sqrt: { min: 1, max: 1, fn: Math.sqrt },
};

const KEYWORDS = new Set(['if', 'then', 'else', 'and', 'or', 'not']);
const MAX_LENGTH = 500;
const MAX_DEPTH = 64;

type Token = { k: 'num'; v: number } | { k: 'name'; v: string } | { k: 'op'; v: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) {
      out.push({ k: 'num', v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (name) {
      out.push({ k: 'name', v: name[0] });
      i += name[0].length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!='].includes(two)) {
      out.push({ k: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/%^()<>,'.includes(c)) {
      out.push({ k: 'op', v: c });
      i++;
      continue;
    }
    throw new ExpressionError(`Unexpected character "${c}" at ${i + 1}`);
  }
  return out;
}

class Parser {
  private pos = 0;
  private depth = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    const node = this.expr();
    if (this.pos < this.tokens.length) throw new ExpressionError(`Unexpected "${this.peekText()}"`);
    return node;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }
  private peekText(): string {
    return String(this.peek()?.v ?? 'end');
  }
  private isOp(v: string): boolean {
    const t = this.peek();
    return t?.k === 'op' && t.v === v;
  }
  private isWord(v: string): boolean {
    const t = this.peek();
    return t?.k === 'name' && t.v === v;
  }
  private expectOp(v: string): void {
    if (!this.isOp(v)) throw new ExpressionError(`Expected "${v}" but found "${this.peekText()}"`);
    this.pos++;
  }
  private expectWord(v: string): void {
    if (!this.isWord(v)) throw new ExpressionError(`Expected "${v}" but found "${this.peekText()}"`);
    this.pos++;
  }
  private enter(): void {
    if (++this.depth > MAX_DEPTH) throw new ExpressionError('Expression is nested too deeply');
  }

  private expr(): Node {
    this.enter();
    try {
      if (this.isWord('if')) {
        this.pos++;
        const c = this.expr();
        this.expectWord('then');
        const a = this.expr();
        this.expectWord('else');
        const b = this.expr();
        return { t: 'if', c, a, b };
      }
      return this.or();
    } finally {
      this.depth--;
    }
  }
  private or(): Node {
    let a = this.and();
    while (this.isWord('or')) {
      this.pos++;
      a = { t: 'bin', op: 'or', a, b: this.and() };
    }
    return a;
  }
  private and(): Node {
    let a = this.not();
    while (this.isWord('and')) {
      this.pos++;
      a = { t: 'bin', op: 'and', a, b: this.not() };
    }
    return a;
  }
  private not(): Node {
    if (this.isWord('not')) {
      this.pos++;
      this.enter();
      try {
        return { t: 'un', op: 'not', a: this.not() };
      } finally {
        this.depth--;
      }
    }
    return this.cmp();
  }
  private cmp(): Node {
    const a = this.add();
    const t = this.peek();
    if (t?.k === 'op' && ['<', '<=', '>', '>=', '==', '!='].includes(t.v)) {
      this.pos++;
      return { t: 'bin', op: t.v, a, b: this.add() };
    }
    return a;
  }
  private add(): Node {
    let a = this.mul();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.tokens[this.pos++] as Token).v as string;
      a = { t: 'bin', op, a, b: this.mul() };
    }
    return a;
  }
  private mul(): Node {
    let a = this.unary();
    while (this.isOp('*') || this.isOp('/') || this.isOp('%')) {
      const op = (this.tokens[this.pos++] as Token).v as string;
      a = { t: 'bin', op, a, b: this.unary() };
    }
    return a;
  }
  private unary(): Node {
    if (this.isOp('-') || this.isOp('+')) {
      const neg = this.isOp('-');
      this.pos++;
      this.enter();
      try {
        const a = this.unary();
        return neg ? { t: 'un', op: '-', a } : a;
      } finally {
        this.depth--;
      }
    }
    return this.pow();
  }
  private pow(): Node {
    const a = this.atom();
    if (this.isOp('^')) {
      this.pos++;
      return { t: 'bin', op: '^', a, b: this.unary() };
    }
    return a;
  }
  private atom(): Node {
    const t = this.peek();
    if (!t) throw new ExpressionError('Unexpected end of expression');
    if (t.k === 'num') {
      this.pos++;
      return { t: 'num', v: t.v };
    }
    if (t.k === 'name') {
      if (KEYWORDS.has(t.v)) throw new ExpressionError(`Unexpected "${t.v}"`);
      this.pos++;
      if (this.isOp('(')) {
        const spec = FUNCTIONS[t.v];
        if (!Object.hasOwn(FUNCTIONS, t.v) || !spec) throw new ExpressionError(`Unknown function "${t.v}"`);
        this.pos++;
        const args: Node[] = [];
        if (!this.isOp(')')) {
          args.push(this.expr());
          while (this.isOp(',')) {
            this.pos++;
            args.push(this.expr());
          }
        }
        this.expectOp(')');
        if (args.length < spec.min || args.length > spec.max) throw new ExpressionError(`Wrong number of arguments for ${t.v}()`);
        return { t: 'call', fn: t.v, args };
      }
      return { t: 'var', name: t.v };
    }
    if (t.v === '(') {
      this.pos++;
      const e = this.expr();
      this.expectOp(')');
      return e;
    }
    throw new ExpressionError(`Unexpected "${t.v}"`);
  }
}

function evaluate(node: Node, scope: Readonly<Record<string, number>>): number {
  switch (node.t) {
    case 'num':
      return node.v;
    case 'var': {
      if (!Object.hasOwn(scope, node.name)) throw new ExpressionError(`Unknown variable "${node.name}"`);
      const v = scope[node.name];
      if (typeof v !== 'number') throw new ExpressionError(`Variable "${node.name}" is not a number`);
      return v;
    }
    case 'un': {
      const a = evaluate(node.a, scope);
      return node.op === '-' ? -a : a ? 0 : 1;
    }
    case 'if':
      return evaluate(node.c, scope) ? evaluate(node.a, scope) : evaluate(node.b, scope);
    case 'call':
      return FUNCTIONS[node.fn]!.fn(...node.args.map((a) => evaluate(a, scope)));
    case 'bin': {
      if (node.op === 'and') return evaluate(node.a, scope) && evaluate(node.b, scope) ? 1 : 0;
      if (node.op === 'or') return evaluate(node.a, scope) || evaluate(node.b, scope) ? 1 : 0;
      const a = evaluate(node.a, scope);
      const b = evaluate(node.b, scope);
      switch (node.op) {
        case '+':
          return a + b;
        case '-':
          return a - b;
        case '*':
          return a * b;
        case '/':
          return a / b;
        case '%':
          return a % b;
        case '^':
          return a ** b;
        case '<':
          return a < b ? 1 : 0;
        case '<=':
          return a <= b ? 1 : 0;
        case '>':
          return a > b ? 1 : 0;
        case '>=':
          return a >= b ? 1 : 0;
        case '==':
          return a === b ? 1 : 0;
        case '!=':
          return a !== b ? 1 : 0;
      }
      throw new ExpressionError(`Unknown operator "${node.op}"`);
    }
  }
}

export interface CompiledExpression {
  readonly source: string;
  /** Variable names the expression reads. */
  readonly variables: ReadonlySet<string>;
  /** Evaluates against the scope; throws ExpressionError on unknown variables or a non-finite result. */
  evaluate(scope: Readonly<Record<string, number>>): number;
}

function collectVariables(node: Node, out: Set<string>): void {
  switch (node.t) {
    case 'var':
      out.add(node.name);
      return;
    case 'un':
      collectVariables(node.a, out);
      return;
    case 'bin':
      collectVariables(node.a, out);
      collectVariables(node.b, out);
      return;
    case 'if':
      collectVariables(node.c, out);
      collectVariables(node.a, out);
      collectVariables(node.b, out);
      return;
    case 'call':
      node.args.forEach((a) => collectVariables(a, out));
      return;
    case 'num':
      return;
  }
}

/** Parses a formula once. Throws ExpressionError with a readable message on bad syntax. */
export function compileExpression(source: string): CompiledExpression {
  if (source.length > MAX_LENGTH) throw new ExpressionError(`Expression is longer than ${MAX_LENGTH} characters`);
  const tree = new Parser(tokenize(source)).parse();
  const variables = new Set<string>();
  collectVariables(tree, variables);
  return {
    source,
    variables,
    evaluate(scope) {
      const v = evaluate(tree, scope);
      if (!Number.isFinite(v)) throw new ExpressionError('Result is not a finite number');
      return v;
    },
  };
}
