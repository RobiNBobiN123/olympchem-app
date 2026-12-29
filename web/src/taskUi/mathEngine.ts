// Exact rational arithmetic & safe scientific evaluator (NO eval / Function).
// Ported from ValentKit/math/exact.mjs with exact scientific special cases.

export interface Rational {
  p: bigint;
  q: bigint;
}

export type SolveResult =
  | { kind: "roots"; values: Rational[] }
  | { kind: "radical"; center: Rational; radicand: Rational }
  | { kind: "none" }
  | { kind: "all" };

export type SystemResult =
  | { kind: "unique"; values: Rational[] }
  | { kind: "infinite" }
  | { kind: "none" };

export interface CalcEvalOk {
  ok: true;
  exact: Rational | null;
  approx: number;
  displayExact: string | null;
  displayDecimal: string;
  isApprox: boolean;
}

export interface CalcEvalErr {
  ok: false;
  error: string;
}

export type CalcEvalResult = CalcEvalOk | CalcEvalErr;

function requireThat(cond: unknown, msg = "Проверьте выражение"): asserts cond {
  if (!cond) throw new Error(msg);
}

const absBig = (a: bigint): bigint => (a < 0n ? -a : a);

export function Q(p: bigint | number | string, q: bigint | number | string = 1n): Rational {
  let np = BigInt(p);
  let nq = BigInt(q);
  requireThat(nq !== 0n, "Деление на ноль");
  if (nq < 0n) {
    np = -np;
    nq = -nq;
  }
  requireThat(
    absBig(np).toString().length + nq.toString().length <= 2048,
    "Слишком большое число"
  );
  let a = absBig(np);
  let b = nq;
  while (b !== 0n) {
    const t = a % b;
    a = b;
    b = t;
  }
  return { p: np / a, q: nq / a };
}

export function formatRational(r: Rational): string {
  return r.q === 1n ? String(r.p) : `${r.p}/${r.q}`;
}

export function rationalizeToNumber(r: Rational): number {
  if (r.q === 1n) return Number(r.p);
  const absStr = absBig(r.p).toString();
  const qStr = r.q.toString();
  if (absStr.length < 280 && qStr.length < 280) {
    return Number(r.p) / Number(r.q);
  }
  return Number(decimal(r, 15));
}

export const addQ = (a: Rational, b: Rational): Rational =>
  Q(a.p * b.q + b.p * a.q, a.q * b.q);
export const negQ = (a: Rational): Rational => Q(-a.p, a.q);
export const mulQ = (a: Rational, b: Rational): Rational => Q(a.p * b.p, a.q * b.q);
export const divQ = (a: Rational, b: Rational): Rational => Q(a.p * b.q, a.q * b.p);

const Z = Q(0n);
const U = Q(1n);

function parseNumberQ(token: string): Rational {
  const [mantissa, expRaw = "0"] = token.toLowerCase().split("e");
  const exp = Number(expRaw);
  requireThat(Number.isFinite(exp) && Math.abs(exp) <= 256, "Слишком большой порядок");
  const fracLen = (mantissa.split(".")[1] || "").length;
  const k = fracLen - exp;
  const digits = mantissa.replace(".", "");
  requireThat(/^\d+$/.test(digits), "Проверьте число");
  return Q(
    BigInt(digits) * 10n ** BigInt(Math.max(-k, 0)),
    10n ** BigInt(Math.max(k, 0))
  );
}

export function decimal(a: Rational, places = 12): string {
  requireThat(Number.isInteger(places) && places >= 0 && places <= 100);
  const d = 10n ** BigInt(places);
  const n = (absBig(a.p) * d * 2n + a.q) / (2n * a.q);
  const intPart = String(n / d);
  const fracPart =
    places > 0 && n % d !== 0n
      ? "." + String(n % d).padStart(places, "0").replace(/0+$/, "")
      : "";
  return (a.p < 0n && n !== 0n ? "-" : "") + intPart + fracPart;
}

export function formatRuNumber(val: number, maxSig = 12): string {
  if (!Number.isFinite(val)) return "Ошибка";
  if (Math.abs(val) < 1e-14) return "0";
  const rounded = Number(val.toPrecision(maxSig));
  if (Math.abs(rounded) >= 1e12 || (Math.abs(rounded) > 0 && Math.abs(rounded) < 1e-7)) {
    return rounded.toExponential(8).replace(/\.?0+e/, "e").replace(".", ",");
  }
  return String(rounded).replace(".", ",");
}

export function formatRuDecimalFromRational(r: Rational, places = 12): string {
  return decimal(r, places).replace(".", ",");
}

function isqrtBig(n: bigint): bigint {
  if (n < 2n) return n;
  let a = n;
  let b = (a + 1n) / 2n;
  while (b < a) {
    a = b;
    b = (a + n / a) / 2n;
  }
  return a;
}

export function sqrtExactQ(r: Rational): Rational | null {
  if (r.p < 0n) return null;
  if (r.p === 0n) return Z;
  const u = isqrtBig(r.p);
  const v = isqrtBig(r.q);
  if (u * u === r.p && v * v === r.q) {
    return Q(u, v);
  }
  return null;
}

// ==================== POLYNOMIAL & EQUATION ENGINE ====================

type Poly = [Rational, Rational, Rational];

const makePoly = (c: Rational, l: Rational = Z, h: Rational = Z): Poly => [c, l, h];
const addPoly = (a: Poly, b: Poly): Poly => [
  addQ(a[0], b[0]),
  addQ(a[1], b[1]),
  addQ(a[2], b[2]),
];
const negPoly = (a: Poly): Poly => [negQ(a[0]), negQ(a[1]), negQ(a[2])];

function mulPoly(a: Poly, b: Poly): Poly {
  const t: Rational[] = [Z, Z, Z, Z, Z];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      t[i + j] = addQ(t[i + j], mulQ(a[i], b[j]));
    }
  }
  requireThat(t[3].p === 0n && t[4].p === 0n, "Степень выше второй не поддерживается");
  return [t[0], t[1], t[2]];
}

function asConstant(a: Poly): Rational {
  requireThat(a[1].p === 0n && a[2].p === 0n, "Здесь нужно число, не x");
  return a[0];
}

function normalizeEquationText(raw: string): string {
  return raw
    .replaceAll("−", "-")
    .replaceAll("–", "-")
    .replace(/[×·]/g, "*")
    .replaceAll("÷", "/")
    .replaceAll(",", ".")
    .replaceAll("²", "^2")
    .replaceAll("X", "x")
    .replaceAll("х", "x")
    .replaceAll("Х", "x")
    .trim();
}

function parsePoly(raw: string, allowX: boolean): Poly {
  requireThat(typeof raw === "string" && raw.length > 0 && raw.length <= 240, "Проверьте выражение");
  const s = normalizeEquationText(raw);
  const tokens = s.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\S/g) || [];
  let i = 0;
  let depth = 0;

  const eat = (tok: string) => {
    if (tokens[i] === tok) {
      i++;
      return true;
    }
    return false;
  };

  function atom(): Poly {
    if (eat("(")) {
      depth++;
      requireThat(depth <= 12, "Слишком глубокие скобки");
      const a = sum();
      requireThat(eat(")"), "Не хватает закрывающей скобки");
      depth--;
      return a;
    }
    if (allowX && eat("x")) {
      return makePoly(Z, U);
    }
    const cur = tokens[i];
    requireThat(cur !== undefined && /^[.0-9]/.test(cur) && cur !== ".", "Проверьте выражение");
    i++;
    return makePoly(parseNumberQ(cur));
  }

  function signed(): Poly {
    if (eat("-")) return negPoly(signed());
    if (eat("+")) return signed();
    let a = atom();
    if (eat("^")) {
      const n = asConstant(signed());
      requireThat(n.q === 1n && absBig(n.p) <= 256n, "Проверьте показатель степени");
      requireThat(n.p !== 0n || a.some((v) => v.p !== 0n), "Неопределённость 0⁰");
      if (n.p < 0n) {
        a = makePoly(divQ(U, asConstant(a)));
      }
      let res = makePoly(U);
      const count = absBig(n.p);
      for (let j = 0n; j < count; j++) {
        res = mulPoly(res, a);
      }
      return res;
    }
    return a;
  }

  function product(): Poly {
    let a = signed();
    while (i < tokens.length) {
      if (eat("*") || (allowX && tokens[i] === "x") || tokens[i] === "(") {
        a = mulPoly(a, signed());
      } else if (eat("/")) {
        const b = asConstant(signed());
        a = [divQ(a[0], b), divQ(a[1], b), divQ(a[2], b)];
      } else {
        break;
      }
    }
    return a;
  }

  function sum(): Poly {
    let a = product();
    while (true) {
      if (eat("+")) a = addPoly(a, product());
      else if (eat("-")) a = addPoly(a, negPoly(product()));
      else return a;
    }
  }

  const out = sum();
  requireThat(i === tokens.length, "Проверьте синтаксис выражения");
  return out;
}

export function exact(raw: string): Rational {
  return asConstant(parsePoly(raw, false));
}

export function solveEquation(raw: string): SolveResult {
  const s = normalizeEquationText(raw);
  const sides = s.split("=");
  requireThat(sides.length === 2, "Нужен один знак равенства «=»");
  requireThat(sides[0].length > 0 && sides[1].length > 0, "Заполните обе части уравнения");
  const [c, b, a] = addPoly(parsePoly(sides[0], true), negPoly(parsePoly(sides[1], true)));
  if (a.p === 0n) {
    return b.p !== 0n
      ? { kind: "roots", values: [divQ(negQ(c), b)] }
      : { kind: c.p !== 0n ? "none" : "all" };
  }
  const D = addQ(mulQ(b, b), negQ(mulQ(Q(4n), mulQ(a, c))));
  if (D.p < 0n) return { kind: "none" };
  const u = isqrtBig(D.p);
  const v = isqrtBig(D.q);
  const den = mulQ(Q(2n), a);
  if (u * u !== D.p || v * v !== D.q) {
    return {
      kind: "radical",
      center: divQ(negQ(b), den),
      radicand: divQ(D, mulQ(den, den)),
    };
  }
  const deltas = u !== 0n ? [Q(u, v), Q(-u, v)] : [Z];
  const values = deltas.map((k) => divQ(addQ(negQ(b), k), den));
  values.sort((x, y) => (x.p * y.q < y.p * x.q ? -1 : x.p * y.q > y.p * x.q ? 1 : 0));
  return { kind: "roots", values };
}

export function solveQuadraticCoeffs(aStr: string, bStr: string, cStr: string): SolveResult {
  const a = exact(aStr.trim() || "0");
  const b = exact(bStr.trim() || "0");
  const c = exact(cStr.trim() || "0");
  if (a.p === 0n) {
    return b.p !== 0n
      ? { kind: "roots", values: [divQ(negQ(c), b)] }
      : { kind: c.p !== 0n ? "none" : "all" };
  }
  const D = addQ(mulQ(b, b), negQ(mulQ(Q(4n), mulQ(a, c))));
  if (D.p < 0n) return { kind: "none" };
  const u = isqrtBig(D.p);
  const v = isqrtBig(D.q);
  const den = mulQ(Q(2n), a);
  if (u * u !== D.p || v * v !== D.q) {
    return {
      kind: "radical",
      center: divQ(negQ(b), den),
      radicand: divQ(D, mulQ(den, den)),
    };
  }
  const deltas = u !== 0n ? [Q(u, v), Q(-u, v)] : [Z];
  const values = deltas.map((k) => divQ(addQ(negQ(b), k), den));
  values.sort((x, y) => (x.p * y.q < y.p * x.q ? -1 : x.p * y.q > y.p * x.q ? 1 : 0));
  return { kind: "roots", values };
}

export function solveSystem(rows: string[][]): SystemResult {
  const n = rows.length;
  requireThat(n >= 2 && n <= 4 && rows.every((r) => r.length === n + 1), "Некорректный размер системы");
  const m: Rational[][] = rows.map((r) =>
    r.map((cell) => exact(cell.trim() === "" ? "0" : cell.trim()))
  );
  let p = 0;
  for (let j = 0; j < n; j++) {
    const k = m.findIndex((r, i) => i >= p && r[j].p !== 0n);
    if (k < 0) continue;
    [m[p], m[k]] = [m[k], m[p]];
    const d = m[p][j];
    m[p] = m[p].map((x) => divQ(x, d));
    for (let i = 0; i < n; i++) {
      if (i !== p) {
        const factor = m[i][j];
        m[i] = m[i].map((x, l) => addQ(x, negQ(mulQ(factor, m[p][l]))));
      }
    }
    p++;
  }
  if (m.some((r) => r[n].p !== 0n && r.slice(0, n).every((x) => x.p === 0n))) {
    return { kind: "none" };
  }
  return p < n ? { kind: "infinite" } : { kind: "unique", values: m.map((r) => r[n]) };
}

// ==================== SCIENTIFIC EVALUATOR (EXACT WHEN POSSIBLE) ====================

interface EvalVal {
  q: Rational | null;
  n: number;
  approx: boolean;
}

const makeExact = (q: Rational): EvalVal => ({
  q,
  n: rationalizeToNumber(q),
  approx: false,
});

const makeApprox = (n: number): EvalVal => {
  requireThat(Number.isFinite(n), "Результат выходит за пределы расчёта");
  return { q: null, n, approx: true };
};

function powExactOrApprox(base: EvalVal, exp: EvalVal): EvalVal {
  if (exp.q && exp.q.q === 1n && absBig(exp.q.p) <= 256n && base.q) {
    const p = exp.q.p;
    if (p === 0n) {
      requireThat(base.q.p !== 0n, "Неопределённость 0⁰");
      return makeExact(U);
    }
    let b = p < 0n ? divQ(U, base.q) : base.q;
    let res = U;
    let e = absBig(p);
    while (e > 0n) {
      if (e & 1n) res = mulQ(res, b);
      e >>= 1n;
      if (e > 0n) b = mulQ(b, b);
    }
    return makeExact(res);
  }
  requireThat(!(base.n === 0 && exp.n <= 0), "Недопустимая степень нуля");
  if (base.n < 0 && (!exp.q || exp.q.q !== 1n)) {
    throw new Error("Отрицательное число в дробной степени");
  }
  return makeApprox(Math.pow(base.n, exp.n));
}

function normalizeSciText(raw: string): string {
  return raw
    .replaceAll("−", "-")
    .replaceAll("–", "-")
    .replace(/[×·]/g, "*")
    .replaceAll("÷", "/")
    .replaceAll(",", ".")
    .replaceAll("²", "^2")
    .replaceAll("³", "^3")
    .trim();
}

function evalScientific(
  raw: string,
  opts: { deg: boolean; ans?: Rational | number | null }
): EvalVal {
  requireThat(typeof raw === "string" && raw.trim().length > 0, "Введите выражение");
  const s = normalizeSciText(raw);
  requireThat(s.length <= 240, "Выражение слишком длинное");

  const tokenRe =
    /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|Ans|asin|acos|atan|sin|cos|tan|log|ln|sqrt|π|e|[()+*/^%-]/g;
  const tokens = s.match(tokenRe) || [];
  requireThat(tokens.join("") === s && tokens.length <= 180, "Проверьте выражение");

  let i = 0;
  let depth = 0;
  const eat = (c: string): boolean => {
    if (tokens[i] === c) {
      i++;
      return true;
    }
    return false;
  };

  function exactLog10(q: Rational): Rational | null {
    if (q.p <= 0n) return null;
    if (q.p === 1n && q.q === 1n) return Z;
    if (q.q === 1n) {
      let x = q.p;
      let k = 0n;
      while (x > 1n) {
        if (x % 10n !== 0n) return null;
        x /= 10n;
        k++;
      }
      return Q(k, 1n);
    }
    if (q.p === 1n) {
      let x = q.q;
      let k = 0n;
      while (x > 1n) {
        if (x % 10n !== 0n) return null;
        x /= 10n;
        k--;
      }
      return Q(k, 1n);
    }
    return null;
  }

  function applyFn(name: string, arg: EvalVal): EvalVal {
    if (name === "sqrt") {
      requireThat(arg.n >= 0, "Корень из отрицательного числа");
      if (arg.q) {
        const sq = sqrtExactQ(arg.q);
        if (sq) return makeExact(sq);
      }
      return makeApprox(Math.sqrt(arg.n));
    }
    if (name === "log") {
      requireThat(arg.n > 0, "Логарифм определён для чисел > 0");
      if (arg.q) {
        const ex = exactLog10(arg.q);
        if (ex) return makeExact(ex);
      }
      return makeApprox(Math.log10(arg.n));
    }
    if (name === "ln") {
      requireThat(arg.n > 0, "Натуральный логарифм определён для чисел > 0");
      if (arg.q && arg.q.p === 1n && arg.q.q === 1n) return makeExact(Z);
      return makeApprox(Math.log(arg.n));
    }

    const toRad = opts.deg ? Math.PI / 180 : 1;
    const fromRad = opts.deg ? 180 / Math.PI : 1;

    if (name === "sin") {
      if (opts.deg && arg.q && arg.q.q === 1n) {
        const mod = ((Number(arg.q.p % 360n) + 360) % 360);
        if (mod === 0 || mod === 180) return makeExact(Z);
        if (mod === 30 || mod === 150) return makeExact(Q(1n, 2n));
        if (mod === 90) return makeExact(U);
        if (mod === 210 || mod === 330) return makeExact(Q(-1n, 2n));
        if (mod === 270) return makeExact(Q(-1n, 1n));
      }
      return makeApprox(Math.sin(arg.n * toRad));
    }
    if (name === "cos") {
      if (opts.deg && arg.q && arg.q.q === 1n) {
        const mod = ((Number(arg.q.p % 360n) + 360) % 360);
        if (mod === 0) return makeExact(U);
        if (mod === 60 || mod === 300) return makeExact(Q(1n, 2n));
        if (mod === 90 || mod === 270) return makeExact(Z);
        if (mod === 120 || mod === 240) return makeExact(Q(-1n, 2n));
        if (mod === 180) return makeExact(Q(-1n, 1n));
      }
      return makeApprox(Math.cos(arg.n * toRad));
    }
    if (name === "tan") {
      if (opts.deg && arg.q && arg.q.q === 1n) {
        const mod = ((Number(arg.q.p % 180n) + 180) % 180);
        if (mod === 90) throw new Error("Тангенс не определён при 90°");
        if (mod === 0) return makeExact(Z);
        if (mod === 45) return makeExact(U);
        if (mod === 135) return makeExact(Q(-1n, 1n));
      }
      const c = Math.cos(arg.n * toRad);
      requireThat(Math.abs(c) > 1e-14, "Тангенс не определён");
      return makeApprox(Math.tan(arg.n * toRad));
    }
    if (name === "asin") {
      requireThat(arg.n >= -1 && arg.n <= 1, "Арксинус определён на [−1; 1]");
      return makeApprox(Math.asin(arg.n) * fromRad);
    }
    if (name === "acos") {
      requireThat(arg.n >= -1 && arg.n <= 1, "Арккосинус определён на [−1; 1]");
      return makeApprox(Math.acos(arg.n) * fromRad);
    }
    if (name === "atan") {
      return makeApprox(Math.atan(arg.n) * fromRad);
    }
    throw new Error("Неизвестная функция");
  }

  function atom(): EvalVal {
    const k = tokens[i++];
    requireThat(k !== undefined, "Незавершённое выражение");
    let val: EvalVal;
    if (k === "(") {
      depth++;
      requireThat(depth <= 12, "Слишком глубокие скобки");
      val = add();
      requireThat(eat(")"), "Не хватает закрывающей скобки");
      depth--;
    } else if (k === "π") {
      val = makeApprox(Math.PI);
    } else if (k === "e") {
      val = makeApprox(Math.E);
    } else if (k === "Ans") {
      if (opts.ans && typeof opts.ans === "object" && "p" in opts.ans) {
        val = makeExact(opts.ans);
      } else if (typeof opts.ans === "number" && Number.isFinite(opts.ans)) {
        val = makeApprox(opts.ans);
      } else {
        val = makeExact(Z);
      }
    } else if (/^[0-9.]/.test(k) && k !== ".") {
      val = makeExact(parseNumberQ(k));
    } else if (/^(?:asin|acos|atan|sin|cos|tan|log|ln|sqrt)$/.test(k)) {
      requireThat(eat("("), `Откройте скобку после ${k}`);
      depth++;
      requireThat(depth <= 12, "Слишком глубокие скобки");
      const arg = add();
      requireThat(eat(")"), "Не хватает закрывающей скобки");
      depth--;
      val = applyFn(k, arg);
    } else {
      throw new Error("Проверьте выражение");
    }

    while (eat("%")) {
      val = val.q ? makeExact(divQ(val.q, Q(100n))) : makeApprox(val.n / 100);
    }
    return val;
  }

  function power(): EvalVal {
    const base = atom();
    if (eat("^")) {
      const exp = unary();
      return powExactOrApprox(base, exp);
    }
    return base;
  }

  function unary(): EvalVal {
    if (eat("-")) {
      const v = unary();
      return v.q ? makeExact(negQ(v.q)) : makeApprox(-v.n);
    }
    if (eat("+")) {
      return unary();
    }
    return power();
  }

  function isImplicitMulStart(tok?: string): boolean {
    if (!tok) return false;
    return (
      tok === "(" ||
      tok === "π" ||
      tok === "e" ||
      tok === "Ans" ||
      /^(?:asin|acos|atan|sin|cos|tan|log|ln|sqrt)$/.test(tok)
    );
  }

  function mult(): EvalVal {
    let x = unary();
    while (i < tokens.length) {
      if (eat("*")) {
        const y = unary();
        x = x.q && y.q ? makeExact(mulQ(x.q, y.q)) : makeApprox(x.n * y.n);
      } else if (eat("/")) {
        const y = unary();
        requireThat(y.q ? y.q.p !== 0n : y.n !== 0, "Деление на ноль");
        x = x.q && y.q ? makeExact(divQ(x.q, y.q)) : makeApprox(x.n / y.n);
      } else if (isImplicitMulStart(tokens[i])) {
        const y = unary();
        x = x.q && y.q ? makeExact(mulQ(x.q, y.q)) : makeApprox(x.n * y.n);
      } else {
        break;
      }
    }
    return x;
  }

  function add(): EvalVal {
    let x = mult();
    while (true) {
      if (eat("+")) {
        const y = mult();
        x = x.q && y.q ? makeExact(addQ(x.q, y.q)) : makeApprox(x.n + y.n);
      } else if (eat("-")) {
        const y = mult();
        x = x.q && y.q ? makeExact(addQ(x.q, negQ(y.q))) : makeApprox(x.n - y.n);
      } else {
        return x;
      }
    }
  }

  const out = add();
  requireThat(i === tokens.length, "Проверьте выражение");
  return out;
}

export function evaluateCalcExpression(
  raw: string,
  opts: { deg: boolean; ans?: Rational | number | null }
): CalcEvalResult {
  try {
    const out = evalScientific(raw, opts);
    if (out.q) {
      return {
        ok: true,
        exact: out.q,
        approx: out.n,
        displayExact: formatRational(out.q),
        displayDecimal: formatRuDecimalFromRational(out.q, 12),
        isApprox: false,
      };
    }
    return {
      ok: true,
      exact: null,
      approx: out.n,
      displayExact: null,
      displayDecimal: formatRuNumber(out.n, 12),
      isApprox: true,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error && err.message ? err.message : "Проверьте выражение",
    };
  }
}
