/** Expressions de fonctions pour les graphes : analysées par un petit parseur, jamais exécutées comme du code. */
export class ExprError extends Error {
  constructor(message: string) { super(message); this.name = 'ExprError'; }
}

const FUNCS: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };
export const RESERVED_GRAPH_NAMES: ReadonlySet<string> = new Set(['x', ...Object.keys(CONSTS), ...Object.keys(FUNCS)]);
export const MAX_EXPR = 80;

type Node = (x: number) => number;
type Tok = { t: 'num' | 'id' | 'op'; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z_0-9]*)|([-+*/^(),]))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new ExprError(`caractère inattendu « ${src.slice(i).trim()[0]} » dans « ${src} »`);
    out.push(m[1] !== undefined ? { t: 'num', v: m[1] } : m[2] !== undefined ? { t: 'id', v: m[2] } : { t: 'op', v: m[3] });
    i = re.lastIndex;
  }
  return out;
}

/** Compile `2*x^2-1`, `sin(x)/x`, `exp(-a*x^2)`… en fonction JavaScript. Multiplication explicite obligatoire. */
export function compile(src: string, params?: Record<string, number>): Node {
  if (typeof src !== 'string' || !src.trim()) throw new ExprError('expression vide');
  if (src.length > MAX_EXPR) throw new ExprError(`expression trop longue (${MAX_EXPR} caractères au plus)`);
  const toks = tokenize(src);
  const paramNames = params ? Object.keys(params).filter((k) => !RESERVED_GRAPH_NAMES.has(k)) : [];
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek().v === v;
  const fail = (m: string): never => { throw new ExprError(`${m} dans « ${src} »`); };

  function expr(): Node {
    let l = term();
    while (isOp('+') || isOp('-')) {
      const plus = toks[p++].v === '+';
      const a = l, b = term();
      l = plus ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    return l;
  }
  function term(): Node {
    let l = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const mul = toks[p++].v === '*';
        const a = l, b = unary();
        l = mul ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      } else if (peek() && (peek().t === 'num' || peek().t === 'id' || isOp('('))) {
        fail(`multiplication manquante avant « ${peek().v} » : écris 2*x, pas 2x`);
      } else return l;
    }
  }
  function unary(): Node {
    if (isOp('-')) { p++; const a = unary(); return (x) => -a(x); }
    if (isOp('+')) { p++; return unary(); }
    return power();
  }
  function power(): Node {
    const base = atom();
    if (isOp('^')) { p++; const e = unary(); return (x) => Math.pow(base(x), e(x)); }
    return base;
  }
  function atom(): Node {
    const t = toks[p++];
    if (!t) return fail('expression incomplète');
    if (t.t === 'num') { const v = Number(t.v); return () => v; }
    if (t.t === 'id') {
      if (t.v === 'x') return (x) => x;
      if (Object.prototype.hasOwnProperty.call(CONSTS, t.v)) { const v = CONSTS[t.v]; return () => v; }
      if (Object.prototype.hasOwnProperty.call(FUNCS, t.v)) {
        const f = FUNCS[t.v];
        if (!isOp('(')) return fail(`« ${t.v} » doit être suivi de parenthèses : ${t.v}(x)`);
        p++;
        const a = expr();
        if (!isOp(')')) fail('parenthèse fermante manquante');
        p++;
        return (x) => f(a(x));
      }
      if (params && Object.prototype.hasOwnProperty.call(params, t.v)) {
        const name = t.v;
        return () => params[name];
      }
      const varsHint = paramNames.length ? `x, ${paramNames.join(', ')}` : 'x';
      return fail(`« ${t.v} » inconnu (variable : ${varsHint} ; fonctions : ${Object.keys(FUNCS).join(', ')})`);
    }
    if (t.v === '(') {
      const a = expr();
      if (!isOp(')')) fail('parenthèse fermante manquante');
      p++;
      return a;
    }
    return fail(`symbole inattendu « ${t.v} »`);
  }

  const f = expr();
  if (p < toks.length) fail(`reste « ${toks[p].v} » inattendu`);
  return f;
}
