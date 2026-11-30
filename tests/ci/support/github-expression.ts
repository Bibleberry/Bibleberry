/**
 * Minimal evaluator for the GitHub Actions expression subset used by job-level `if:` conditions
 * in `.github/workflows/merge-queue-batch.yml` (Patient Quill #448).
 *
 * It follows GitHub's documented expression semantics:
 * - Literals: `null`, booleans, numbers and single-quoted strings (`''` escapes a quote).
 * - Operators: `( )`, property dereference `.`, `!`, `<`, `<=`, `>`, `>=`, `==`, `!=`, `&&`, `||`.
 * - Loose equality. Mismatched types are coerced to numbers, and string comparison ignores case.
 * - `&&` / `||` return one of their operands. Falsy values are `false`, `0`, `-0`, `''`, `null`
 *   and `NaN`.
 * - `contains`, `startsWith` and `endsWith` ignore case. `format` uses `{N}` placeholders with
 *   `{{` / `}}` escapes, and a malformed format string is an evaluation error.
 * - Context property names ignore case, and a missing property or a dereference of null is null.
 *
 * Every operand is evaluated eagerly. A result therefore never depends on short-circuiting, and
 * any operand that could raise an evaluation error on GitHub raises one here.
 *
 * This is test tooling. It is not a complete reimplementation of GitHub's evaluator, and hosted
 * runs remain the operational evidence.
 */

export type ExpressionValue = null | boolean | number | string | ExpressionValue[] | { [key: string]: ExpressionValue };

type Token =
  | { kind: 'punct'; value: string }
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'ident'; value: string };

type Node =
  | { type: 'literal'; value: ExpressionValue }
  | { type: 'context'; name: string }
  | { type: 'property'; target: Node; name: string }
  | { type: 'call'; name: string; args: Node[] }
  | { type: 'not'; operand: Node }
  | { type: 'binary'; op: string; left: Node; right: Node };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (['&&', '||', '==', '!=', '<=', '>='].includes(two)) {
      tokens.push({ kind: 'punct', value: two });
      i += 2;
      continue;
    }
    if ('()!,.<>[]'.includes(ch)) {
      tokens.push({ kind: 'punct', value: ch });
      i += 1;
      continue;
    }
    if (ch === "'") {
      let value = '';
      i += 1;
      for (;;) {
        if (i >= source.length) throw new Error('Unterminated string literal');
        if (source[i] === "'") {
          if (source[i + 1] === "'") {
            value += "'";
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        value += source[i];
        i += 1;
      }
      tokens.push({ kind: 'string', value });
      continue;
    }
    const num = /^(?:0x[0-9a-f]+|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i.exec(source.slice(i));
    if (num) {
      tokens.push({ kind: 'number', value: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const ident = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(source.slice(i));
    if (ident) {
      tokens.push({ kind: 'ident', value: ident[0] });
      i += ident[0].length;
      continue;
    }
    throw new Error(`Unexpected character ${JSON.stringify(ch)} at ${i}`);
  }
  return tokens;
}

function parse(source: string): Node {
  const tokens = tokenize(source);
  let pos = 0;
  const peek = () => tokens[pos];
  const isPunct = (value: string) => peek()?.kind === 'punct' && peek()!.value === value;
  const expectPunct = (value: string) => {
    if (!isPunct(value)) throw new Error(`Expected "${value}" at token ${pos}`);
    pos += 1;
  };

  const parseOr = (): Node => {
    let left = parseAnd();
    while (isPunct('||')) {
      pos += 1;
      left = { type: 'binary', op: '||', left, right: parseAnd() };
    }
    return left;
  };
  const parseAnd = (): Node => {
    let left = parseEquality();
    while (isPunct('&&')) {
      pos += 1;
      left = { type: 'binary', op: '&&', left, right: parseEquality() };
    }
    return left;
  };
  const parseEquality = (): Node => {
    let left = parseComparison();
    while (isPunct('==') || isPunct('!=')) {
      const op = (tokens[pos] as { value: string }).value;
      pos += 1;
      left = { type: 'binary', op, left, right: parseComparison() };
    }
    return left;
  };
  const parseComparison = (): Node => {
    let left = parseUnary();
    while (isPunct('<') || isPunct('<=') || isPunct('>') || isPunct('>=')) {
      const op = (tokens[pos] as { value: string }).value;
      pos += 1;
      left = { type: 'binary', op, left, right: parseUnary() };
    }
    return left;
  };
  const parseUnary = (): Node => {
    if (isPunct('!')) {
      pos += 1;
      return { type: 'not', operand: parseUnary() };
    }
    return parsePostfix();
  };
  const parsePostfix = (): Node => {
    let node = parsePrimary();
    for (;;) {
      if (isPunct('.')) {
        pos += 1;
        const name = peek();
        if (name?.kind !== 'ident') throw new Error('Expected property name after "."');
        pos += 1;
        node = { type: 'property', target: node, name: name.value };
        continue;
      }
      if (isPunct('[')) {
        pos += 1;
        const index = peek();
        if (index?.kind !== 'string') throw new Error('Only string index access is supported');
        pos += 1;
        expectPunct(']');
        node = { type: 'property', target: node, name: index.value };
        continue;
      }
      return node;
    }
  };
  const parsePrimary = (): Node => {
    const token = peek();
    if (!token) throw new Error('Unexpected end of expression');
    if (token.kind === 'punct' && token.value === '(') {
      pos += 1;
      const inner = parseOr();
      expectPunct(')');
      return inner;
    }
    pos += 1;
    if (token.kind === 'string' || token.kind === 'number') {
      return { type: 'literal', value: token.value };
    }
    if (token.kind === 'ident') {
      const lower = token.value.toLowerCase();
      if (lower === 'true' || lower === 'false') return { type: 'literal', value: lower === 'true' };
      if (lower === 'null') return { type: 'literal', value: null };
      if (isPunct('(')) {
        pos += 1;
        const args: Node[] = [];
        if (!isPunct(')')) {
          args.push(parseOr());
          while (isPunct(',')) {
            pos += 1;
            args.push(parseOr());
          }
        }
        expectPunct(')');
        return { type: 'call', name: lower, args };
      }
      return { type: 'context', name: token.value };
    }
    throw new Error(`Unexpected token ${JSON.stringify(token)}`);
  };

  const root = parseOr();
  if (pos !== tokens.length) throw new Error(`Unexpected trailing tokens at ${pos}`);
  return root;
}

function isObject(value: ExpressionValue): value is { [key: string]: ExpressionValue } {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function truthy(value: ExpressionValue): boolean {
  if (value === null) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value);
  if (typeof value === 'string') return value !== '';
  return true;
}

function toNumber(value: ExpressionValue): number {
  if (value === null) return 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    if (value.trim() === '') return 0;
    const n = Number(value);
    return Number.isNaN(n) ? Number.NaN : n;
  }
  return Number.NaN;
}

export function toExpressionString(value: ExpressionValue): string {
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  return Array.isArray(value) ? 'Array' : 'Object';
}

function looseEquals(a: ExpressionValue, b: ExpressionValue): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') return a === b;
  if (typeof a === typeof b && a !== null && b !== null) return a === b;
  if (a === null && b === null) return true;
  const na = toNumber(a);
  const nb = toNumber(b);
  return !Number.isNaN(na) && !Number.isNaN(nb) && na === nb;
}

function compare(op: string, a: ExpressionValue, b: ExpressionValue): boolean {
  let left: number | string;
  let right: number | string;
  if (typeof a === 'string' && typeof b === 'string') {
    left = a.toLowerCase();
    right = b.toLowerCase();
  } else {
    left = toNumber(a);
    right = toNumber(b);
    if (Number.isNaN(left) || Number.isNaN(right)) return false;
  }
  if (op === '<') return left < right;
  if (op === '<=') return left <= right;
  if (op === '>') return left > right;
  return left >= right;
}

export function formatExpression(fmt: string, args: ExpressionValue[]): string {
  let out = '';
  let i = 0;
  while (i < fmt.length) {
    const ch = fmt[i];
    if (ch === '{') {
      if (fmt[i + 1] === '{') {
        out += '{';
        i += 2;
        continue;
      }
      const close = fmt.indexOf('}', i);
      const index = close === -1 ? '' : fmt.slice(i + 1, close);
      if (!/^\d+$/.test(index)) throw new Error(`Invalid format string ${JSON.stringify(fmt)}`);
      const arg = Number(index);
      if (arg >= args.length) throw new Error(`Format index ${arg} out of range in ${JSON.stringify(fmt)}`);
      out += toExpressionString(args[arg]);
      i = close + 1;
      continue;
    }
    if (ch === '}') {
      if (fmt[i + 1] === '}') {
        out += '}';
        i += 2;
        continue;
      }
      throw new Error(`Invalid format string ${JSON.stringify(fmt)}`);
    }
    out += ch;
    i += 1;
  }
  return out;
}

function lookup(target: ExpressionValue, name: string): ExpressionValue {
  if (!isObject(target)) return null;
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(target)) {
    if (key.toLowerCase() === lower) return value ?? null;
  }
  return null;
}

function callFunction(name: string, args: ExpressionValue[]): ExpressionValue {
  const arity = (n: number) => {
    if (args.length !== n) throw new Error(`${name}() expects ${n} arguments, got ${args.length}`);
  };
  switch (name) {
    case 'contains': {
      arity(2);
      const [search, item] = args;
      if (Array.isArray(search)) return search.some((el) => looseEquals(el, item));
      return toExpressionString(search).toLowerCase().includes(toExpressionString(item).toLowerCase());
    }
    case 'startswith':
      arity(2);
      return toExpressionString(args[0]).toLowerCase().startsWith(toExpressionString(args[1]).toLowerCase());
    case 'endswith':
      arity(2);
      return toExpressionString(args[0]).toLowerCase().endsWith(toExpressionString(args[1]).toLowerCase());
    case 'format':
      if (args.length < 1) throw new Error('format() expects at least 1 argument');
      return formatExpression(toExpressionString(args[0]), args.slice(1));
    case 'success':
    case 'always':
      arity(0);
      return true;
    case 'failure':
    case 'cancelled':
      arity(0);
      return false;
    default:
      // fromJSON, hashFiles, toJSON, join and others are deliberately unsupported, so a
      // workflow change that starts using them has to extend this evaluator and its tests.
      throw new Error(`Unsupported expression function ${name}()`);
  }
}

function evaluateNode(node: Node, contexts: Record<string, ExpressionValue>): ExpressionValue {
  switch (node.type) {
    case 'literal':
      return node.value;
    case 'context': {
      const key = Object.keys(contexts).find((k) => k.toLowerCase() === node.name.toLowerCase());
      if (key === undefined) throw new Error(`Unknown context ${node.name}`);
      return contexts[key] ?? null;
    }
    case 'property':
      return lookup(evaluateNode(node.target, contexts), node.name);
    case 'call':
      return callFunction(node.name, node.args.map((arg) => evaluateNode(arg, contexts)));
    case 'not':
      return !truthy(evaluateNode(node.operand, contexts));
    case 'binary': {
      const left = evaluateNode(node.left, contexts);
      const right = evaluateNode(node.right, contexts);
      if (node.op === '&&') return truthy(left) ? right : left;
      if (node.op === '||') return truthy(left) ? left : right;
      if (node.op === '==') return looseEquals(left, right);
      if (node.op === '!=') return !looseEquals(left, right);
      return compare(node.op, left, right);
    }
  }
}

export function evaluateExpression(source: string, contexts: Record<string, ExpressionValue>): ExpressionValue {
  const trimmed = source.trim();
  const unwrapped = /^\$\{\{([\s\S]*)\}\}$/.exec(trimmed)?.[1] ?? trimmed;
  return evaluateNode(parse(unwrapped), contexts);
}

/**
 * Extracts a job's `if:` condition from workflow YAML text. Supports the two forms the
 * coordinator uses: a single-line `if: ${{ ... }}` and a folded `if: >-` block. The folded form
 * returns its lines joined with newlines, which is equivalent whitespace for an expression.
 */
export function extractJobIf(workflowText: string, jobId: string): string {
  const lines = workflowText.split('\n');
  const start = lines.findIndex((line) => line === `  ${jobId}:`);
  if (start === -1) throw new Error(`Job ${jobId} not found`);
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^ {2}\S/.test(line) || /^\S/.test(line)) break;
    const single = /^ {4}if: (?!>-)(.+)$/.exec(line);
    if (single) return single[1];
    if (/^ {4}if: >-\s*$/.test(line)) {
      const body: string[] = [];
      for (let j = i + 1; j < lines.length; j += 1) {
        if (!/^ {6}/.test(lines[j])) break;
        body.push(lines[j].trim());
      }
      return body.join('\n');
    }
  }
  throw new Error(`Job ${jobId} has no if: condition`);
}
