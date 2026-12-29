import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { History, Palette, X } from "lucide-react";
import {
  charAfterCursor,
  charBeforeCursor,
  createEmptyExprState,
  deleteBack,
  ExprCursor,
  ExprNode,
  ExprState,
  insertFraction,
  insertText,
  isExprEmpty,
  listLength,
  moveLeft,
  moveRight,
  serializeToExpr,
  serializeToReadable,
} from "./fractionTree";
import {
  decimal,
  evaluateCalcExpression,
  formatRational,
  formatRuNumber,
  Q,
  Rational,
  solveEquation,
  solveQuadraticCoeffs,
  SolveResult,
  solveSystem,
  SystemResult,
} from "./mathEngine";
import {
  CalcHistoryEntry,
  loadCalcHistory,
  loadCalcSkin,
  saveCalcHistory,
  saveCalcSkin,
} from "./storage";
import { useTaskUi } from "./TaskUiContext";

type CalcMode = "calc" | "eq";
type EqSubMode = "single" | "quad" | "sys";

const SKINS: Array<{ cls: string; label: string; swatch: string }> = [
  { cls: "", label: "Графит", swatch: "#29354a" },
  { cls: "pink", label: "Розовый", swatch: "#f3c9d6" },
  { cls: "ice", label: "Голубой", swatch: "#b8dff8" },
  { cls: "green", label: "Мята", swatch: "#ace5c8" },
];

function serializeRational(r: Rational | null): { p: string; q: string } | null {
  return r ? { p: String(r.p), q: String(r.q) } : null;
}

function hydrateRational(s: { p: string; q: string } | null): Rational | null {
  if (!s) return null;
  try {
    return Q(BigInt(s.p), BigInt(s.q));
  } catch {
    return null;
  }
}

function samePath(
  a: ExprCursor["path"],
  b: ExprCursor["path"]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].fracId !== b[i].fracId || a[i].part !== b[i].part) return false;
  }
  return true;
}

interface ExprRendererProps {
  nodes: ExprNode[];
  path: ExprCursor["path"];
  cursor: ExprCursor;
  onSetCursor: (c: ExprCursor) => void;
}

function ExprListView({ nodes, path, cursor, onSetCursor }: ExprRendererProps) {
  const isHere = samePath(path, cursor.path);
  let pos = 0;

  if (nodes.length === 0) {
    return (
      <span
        className={`vt-expr-slot ${isHere ? "is-focused" : "is-empty"}`}
        onClick={(e) => {
          e.stopPropagation();
          onSetCursor({ path, offset: 0 });
        }}
      >
        {isHere ? <span className="vt-caret" aria-hidden="true" /> : <span className="vt-slot-box">□</span>}
      </span>
    );
  }

  return (
    <span
      className="vt-expr-seq"
      onClick={(e) => {
        e.stopPropagation();
        onSetCursor({ path, offset: listLength(nodes) });
      }}
    >
      {isHere && cursor.offset === 0 && <span className="vt-caret" aria-hidden="true" />}
      {nodes.map((node, ni) => {
        if (node.kind === "text") {
          const startPos = pos;
          pos += node.value.length;
          const chars = Array.from(node.value);
          return (
            <Fragment key={`t-${ni}`}>
              {chars.map((ch, ci) => {
                const afterOffset = startPos + ci + 1;
                return (
                  <Fragment key={ci}>
                    <span
                      className="vt-expr-ch"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSetCursor({ path, offset: afterOffset });
                      }}
                    >
                      {ch}
                    </span>
                    {isHere && cursor.offset === afterOffset && (
                      <span className="vt-caret" aria-hidden="true" />
                    )}
                  </Fragment>
                );
              })}
            </Fragment>
          );
        }

        const fracPos = pos;
        pos += 1;
        const numPath = [...path, { fracId: node.id, part: "num" as const }];
        const denPath = [...path, { fracId: node.id, part: "den" as const }];
        return (
          <Fragment key={node.id}>
            <span className="vt-frac" data-frac-id={node.id}>
              <span className="vt-frac-num">
                <ExprListView nodes={node.num} path={numPath} cursor={cursor} onSetCursor={onSetCursor} />
              </span>
              <span className="vt-frac-bar" aria-hidden="true" />
              <span className="vt-frac-den">
                <ExprListView nodes={node.den} path={denPath} cursor={cursor} onSetCursor={onSetCursor} />
              </span>
            </span>
            {isHere && cursor.offset === fracPos + 1 && (
              <span className="vt-caret" aria-hidden="true" />
            )}
          </Fragment>
        );
      })}
      <span className="vt-expr-tail-hit" data-pos={fracEndHint(pos)} />
    </span>
  );
}

function fracEndHint(p: number): number {
  return p;
}

function formatSolveResult(res: SolveResult): { headline: string; details?: string } {
  if (res.kind === "none") return { headline: "Действительных корней нет" };
  if (res.kind === "all") return { headline: "Бесконечно много решений (x ∈ ℝ)" };
  if (res.kind === "roots") {
    if (res.values.length === 1) {
      const r = res.values[0];
      const exactStr = formatRational(r);
      const decStr = decimal(r, 8).replace(".", ",");
      return {
        headline: `x = ${exactStr.replace(".", ",")}`,
        details: r.q !== 1n ? `≈ ${decStr}` : undefined,
      };
    }
    const parts = res.values.map((r, i) => `x${i + 1} = ${formatRational(r)}`);
    const decs = res.values
      .filter((r) => r.q !== 1n)
      .map((r) => decimal(r, 6).replace(".", ","));
    return {
      headline: parts.join(";  "),
      details: decs.length ? `Десятично: ${decs.join("; ")}` : undefined,
    };
  }
  // radical: center ± √radicand
  const cStr = res.center.p === 0n ? "" : `${formatRational(res.center)} `;
  const radStr = formatRational(res.radicand);
  const cNum = Number(res.center.p) / Number(res.center.q);
  const rNum = Math.sqrt(Number(res.radicand.p) / Number(res.radicand.q));
  const x1 = formatRuNumber(cNum - rNum, 8);
  const x2 = formatRuNumber(cNum + rNum, 8);
  return {
    headline: `x = ${cStr}± √(${radStr})`,
    details: `x₁ ≈ ${x1};  x₂ ≈ ${x2}`,
  };
}

function formatSystemResult(res: SystemResult): { headline: string; details?: string } {
  if (res.kind === "none") return { headline: "Решений нет (система несовместна)" };
  if (res.kind === "infinite") return { headline: "Бесконечно много решений" };
  const names = ["x", "y", "z", "w"];
  const parts = res.values.map((r, i) => `${names[i]} = ${formatRational(r)}`);
  const decs = res.values.map((r, i) => `${names[i]} ≈ ${decimal(r, 6).replace(".", ",")}`);
  const hasFrac = res.values.some((r) => r.q !== 1n);
  return {
    headline: parts.join(";  "),
    details: hasFrac ? decs.join(";  ") : undefined,
  };
}

export function CalculatorTool() {
  const { session, registerEscapeLayer, insertMassRef } = useTaskUi();
  const userCode = session?.code;

  const [mode, setMode] = useState<CalcMode>("calc");
  const [skin, setSkin] = useState<number>(() => loadCalcSkin(userCode));
  const [deg, setDeg] = useState(true);
  const [shift, setShift] = useState(false);
  const [exprState, setExprState] = useState<ExprState>(() => createEmptyExprState());
  const [resultText, setResultText] = useState("0");
  const [resultError, setResultError] = useState<string | null>(null);
  const [lastExact, setLastExact] = useState<Rational | null>(null);
  const [lastApprox, setLastApprox] = useState<number | null>(null);
  const [lastIsApprox, setLastIsApprox] = useState(false);
  const [showAsDecimal, setShowAsDecimal] = useState(false);
  const [finished, setFinished] = useState(false);
  const [ansRational, setAnsRational] = useState<Rational | null>(null);
  const [ansApprox, setAnsApprox] = useState<number | null>(null);
  const [history, setHistory] = useState<CalcHistoryEntry[]>(() => loadCalcHistory(userCode));

  const [dialog, setDialog] = useState<null | "palette" | "history">(null);

  // Equations state
  const [eqSub, setEqSub] = useState<EqSubMode>("single");
  const [eqText, setEqText] = useState("x²-5x+6=0");
  const [quadA, setQuadA] = useState("1");
  const [quadB, setQuadB] = useState("-5");
  const [quadC, setQuadC] = useState("6");
  const [sysN, setSysN] = useState<2 | 3 | 4>(2);
  const [sysCells, setSysCells] = useState<string[][]>(() => [
    ["1", "1", "4"],
    ["1", "-1", "1"],
  ]);
  const [eqOutput, setEqOutput] = useState<{ headline: string; details?: string; isErr?: boolean } | null>(null);
  const eqInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSkin(loadCalcSkin(userCode));
    setHistory(loadCalcHistory(userCode));
  }, [userCode]);

  useEffect(() => {
    if (!dialog) return;
    return registerEscapeLayer("vt-calc-dialog", 70, () => setDialog(null));
  }, [dialog, registerEscapeLayer]);

  const resizeSystem = (n: 2 | 3 | 4) => {
    setSysN(n);
    setEqOutput(null);
    setSysCells((prev) => {
      const next: string[][] = [];
      for (let r = 0; r < n; r++) {
        const row: string[] = [];
        for (let c = 0; c < n + 1; c++) {
          row.push(prev[r]?.[c] ?? (c === r ? "1" : "0"));
        }
        next.push(row);
      }
      return next;
    });
  };

  // Expose mass insertion hook for PeriodicTableTool
  useEffect(() => {
    insertMassRef.current = (massStr: string) => {
      const clean = massStr.trim();
      if (!clean || clean === "—") return;
      setMode("calc");
      setFinished(false);
      setResultError(null);
      setExprState((prev) => {
        let next = finished ? createEmptyExprState() : prev;
        const before = charBeforeCursor(next);
        const after = charAfterCursor(next);
        if (before && /[0-9π)e%s]/.test(before)) {
          next = insertText(next, "×");
        }
        next = insertText(next, clean);
        if (after && /[0-9.]/.test(after)) {
          next = insertText(next, "×");
          next = moveLeft(next);
        }
        return next;
      });
    };
    return () => {
      insertMassRef.current = null;
    };
  }, [insertMassRef, finished]);

  const handleEvaluate = useCallback(() => {
    try {
      const exprStr = serializeToExpr(exprState.root);
      if (!exprStr.trim()) return;
      const ansVal = ansRational ?? ansApprox ?? Q(0n);
      const res = evaluateCalcExpression(exprStr, { deg, ans: ansVal });
      if (!res.ok) {
        setResultError(res.error);
        setFinished(false);
        return;
      }
      setResultError(null);
      setLastExact(res.exact);
      setLastApprox(res.approx);
      setLastIsApprox(res.isApprox);
      setAnsRational(res.exact);
      setAnsApprox(res.approx);
      const display = res.exact
        ? showAsDecimal
          ? res.displayDecimal
          : res.displayExact || res.displayDecimal
        : `≈ ${res.displayDecimal}`;
      setResultText(display);
      setShowAsDecimal(res.exact ? false : true);
      if (res.exact) {
        setResultText(res.displayExact || res.displayDecimal);
      }
      setFinished(true);

      const entry: CalcHistoryEntry = {
        id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        exprText: serializeToReadable(exprState.root),
        resultText: res.exact ? res.displayExact || res.displayDecimal : `≈ ${res.displayDecimal}`,
        exact: serializeRational(res.exact),
        approx: res.approx,
        isApprox: res.isApprox,
        degMode: deg,
        showAsDecimal: !res.exact,
        savedAt: new Date().toISOString(),
      };
      setHistory((prev) => {
        const next = [entry, ...prev].slice(0, 20);
        saveCalcHistory(userCode, next);
        return next;
      });
    } catch (err) {
      setResultError(err instanceof Error ? err.message : "Проверьте выражение");
      setFinished(false);
    }
  }, [exprState, deg, ansRational, ansApprox, showAsDecimal, userCode]);

  const handleToggleSD = useCallback(() => {
    if (!lastExact && lastApprox === null) {
      setResultError("Сначала нажмите «=»");
      return;
    }
    if (!lastExact) {
      setResultError("Для приближённого значения точная дробь недоступна");
      return;
    }
    setResultError(null);
    const nextDec = !showAsDecimal;
    setShowAsDecimal(nextDec);
    setResultText(
      nextDec
        ? decimal(lastExact, 12).replace(".", ",")
        : formatRational(lastExact)
    );
  }, [lastExact, lastApprox, showAsDecimal]);

  const pressKey = useCallback(
    (k: string) => {
      if (k === "SHIFT") {
        setShift((v) => !v);
        return;
      }
      if (k === "S⇔D") {
        handleToggleSD();
        if (shift) setShift(false);
        return;
      }
      if (k === "AC") {
        setExprState(createEmptyExprState());
        setResultText("0");
        setResultError(null);
        setLastExact(null);
        setLastApprox(null);
        setLastIsApprox(false);
        setShowAsDecimal(false);
        setFinished(false);
        if (shift) setShift(false);
        return;
      }
      if (k === "=") {
        handleEvaluate();
        if (shift) setShift(false);
        return;
      }
      if (k === "←") {
        setExprState((prev) => moveLeft(prev));
        setFinished(false);
        setResultError(null);
        return;
      }
      if (k === "→") {
        setExprState((prev) => moveRight(prev));
        setFinished(false);
        setResultError(null);
        return;
      }
      if (k === "DEL") {
        setExprState((prev) => deleteBack(prev));
        setFinished(false);
        setResultError(null);
        if (shift) setShift(false);
        return;
      }
      if (k === "a/b") {
        setExprState((prev) => {
          const base = finished ? createEmptyExprState() : prev;
          return insertFraction(base);
        });
        setFinished(false);
        setResultError(null);
        if (shift) setShift(false);
        return;
      }

      const continueWithAns = ["×", "÷", "+", "−", "^", "x²", "x³", "x⁻¹", "%", "1/x", "×10ˣ"].includes(k);
      const tokenMap: Record<string, string> = {
        "(−)": "−",
        "√": "sqrt(",
        "x²": "^2",
        "x³": "^3",
        "x⁻¹": "^(−1)",
        "10ˣ": "10^",
        "eˣ": "e^",
        "1/x": "^(−1)",
        "×10ˣ": "×10^",
        "^": "^",
        asin: "asin(",
        acos: "acos(",
        atan: "atan(",
        sin: "sin(",
        cos: "cos(",
        tan: "tan(",
        log: "log(",
        ln: "ln(",
        ".": ",",
      };
      const tok = tokenMap[k] ?? k;

      setExprState((prev) => {
        let base = prev;
        if (finished) {
          base = continueWithAns
            ? insertText(createEmptyExprState(), "Ans")
            : createEmptyExprState();
        }
        return insertText(base, tok);
      });
      setFinished(false);
      setResultError(null);
      if (shift) setShift(false);
    },
    [shift, finished, handleEvaluate, handleToggleSD]
  );

  const handleSolveEq = () => {
    try {
      if (eqSub === "single") {
        const res = solveEquation(eqText);
        setEqOutput(formatSolveResult(res));
      } else if (eqSub === "quad") {
        const res = solveQuadraticCoeffs(quadA, quadB, quadC);
        setEqOutput(formatSolveResult(res));
      } else {
        const res = solveSystem(sysCells);
        setEqOutput(formatSystemResult(res));
      }
    } catch (err) {
      setEqOutput({
        headline: err instanceof Error ? err.message : "Проверьте коэффициенты",
        isErr: true,
      });
    }
  };

  const fnKeys = useMemo(
    () =>
      shift
        ? [
            { id: "SHIFT", label: "SHIFT", sub: "", cls: "lit" },
            { id: "←", label: "←", sub: "" },
            { id: "→", label: "→", sub: "" },
            { id: "π", label: "π", sub: "%" },
            { id: "10ˣ", label: "10ˣ", sub: "log" },
            { id: "eˣ", label: "eˣ", sub: "ln" },
            { id: "e", label: "e", sub: "a/b" },
            { id: "x³", label: "x³", sub: "√" },
            { id: "x⁻¹", label: "x⁻¹", sub: "x²" },
            { id: "^", label: "xʸ", sub: "" },
            { id: "(", label: "(", sub: "" },
            { id: ")", label: ")", sub: "" },
            { id: "(−)", label: "(−)", sub: "" },
            { id: "1/x", label: "1/x", sub: "" },
            { id: "asin", label: "sin⁻¹", sub: "sin" },
            { id: "acos", label: "cos⁻¹", sub: "cos" },
            { id: "atan", label: "tan⁻¹", sub: "tan" },
            { id: "S⇔D", label: "S⇔D", sub: "" },
          ]
        : [
            { id: "SHIFT", label: "SHIFT", sub: "", cls: "shift-btn" },
            { id: "←", label: "←", sub: "" },
            { id: "→", label: "→", sub: "" },
            { id: "%", label: "%", sub: "π" },
            { id: "log", label: "log", sub: "10ˣ" },
            { id: "ln", label: "ln", sub: "eˣ" },
            { id: "a/b", label: "a/b", sub: "e" },
            { id: "√", label: "√", sub: "x³" },
            { id: "x²", label: "x²", sub: "x⁻¹" },
            { id: "^", label: "xʸ", sub: "" },
            { id: "(", label: "(", sub: "" },
            { id: ")", label: ")", sub: "" },
            { id: "(−)", label: "(−)", sub: "" },
            { id: "1/x", label: "1/x", sub: "" },
            { id: "sin", label: "sin", sub: "sin⁻¹" },
            { id: "cos", label: "cos", sub: "cos⁻¹" },
            { id: "tan", label: "tan", sub: "tan⁻¹" },
            { id: "S⇔D", label: "S⇔D", sub: "" },
          ],
    [shift]
  );

  const numKeys = [
    { id: "7", label: "7" },
    { id: "8", label: "8" },
    { id: "9", label: "9" },
    { id: "DEL", label: "DEL", cls: "accent" },
    { id: "AC", label: "AC", cls: "accent" },
    { id: "4", label: "4" },
    { id: "5", label: "5" },
    { id: "6", label: "6" },
    { id: "×", label: "×" },
    { id: "÷", label: "÷" },
    { id: "1", label: "1" },
    { id: "2", label: "2" },
    { id: "3", label: "3" },
    { id: "+", label: "+" },
    { id: "−", label: "−" },
    { id: "0", label: "0" },
    { id: ".", label: "," },
    { id: "×10ˣ", label: "×10ˣ", cls: "exp-btn" },
    { id: "Ans", label: "Ans" },
    { id: "=", label: "=", cls: "eq-btn" },
  ];

  const skinClass = SKINS[skin]?.cls || "";
  const isEmpty = isExprEmpty(exprState.root);

  return (
    <div className="vt-calc-wrap" data-testid="vt-calculator">
      <div className={`vt-calcBody ${skinClass} ${mode === "eq" ? "is-eq" : ""}`}>
        <div className="vt-cHead">
          <div className="vt-calc-mode" role="tablist" aria-label="Режим калькулятора">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "calc"}
              className={mode === "calc" ? "is-active" : ""}
              data-testid="vt-calc-mode-calc"
              onClick={() => setMode("calc")}
            >
              Расчёт
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "eq"}
              className={mode === "eq" ? "is-active" : ""}
              data-testid="vt-calc-mode-eq"
              onClick={() => setMode("eq")}
            >
              Уравнения
            </button>
          </div>
          {mode === "calc" && (
            <button
              type="button"
              className="vt-cHead-btn"
              data-testid="vt-calc-deg-btn"
              aria-label="Переключить градусы и радианы"
              onClick={() => setDeg((v) => !v)}
            >
              {deg ? "DEG" : "RAD"}
            </button>
          )}
          <button
            type="button"
            className="vt-cHead-btn"
            aria-label="Цвет корпуса"
            data-testid="vt-calc-palette-btn"
            onClick={() => setDialog("palette")}
          >
            <Palette size={15} />
          </button>
          {mode === "calc" && (
            <button
              type="button"
              className="vt-cHead-btn"
              aria-label="История вычислений"
              data-testid="vt-calc-history-btn"
              onClick={() => setDialog("history")}
            >
              <History size={15} />
            </button>
          )}
        </div>

        {mode === "calc" ? (
          <>
            <div
              className="vt-screen"
              data-testid="vt-calc-screen"
              onClick={() =>
                setExprState((prev) => ({
                  ...prev,
                  cursor: { path: [], offset: listLength(prev.root) },
                }))
              }
            >
              <div className="vt-screen-status">
                <span className={shift ? "vt-status-chip is-shift" : "vt-status-chip"}>
                  {shift ? "SHIFT" : ""}
                </span>
                <span className="vt-status-chip">{deg ? "DEG" : "RAD"}</span>
                {lastIsApprox && !resultError && <span className="vt-status-chip">≈</span>}
              </div>
              <div className="vt-expr-line" data-vt-local="" data-testid="vt-calc-expr">
                {isEmpty ? (
                  <span className="vt-expr-placeholder">
                    <span className="vt-caret" aria-hidden="true" />
                    Вычисление
                  </span>
                ) : (
                  <ExprListView
                    nodes={exprState.root}
                    path={[]}
                    cursor={exprState.cursor}
                    onSetCursor={(cursor) => setExprState((prev) => ({ ...prev, cursor }))}
                  />
                )}
              </div>
              <div
                className={`vt-res ${resultError ? "is-err" : ""}`}
                data-vt-local=""
                data-testid="vt-calc-res"
                role="status"
                aria-live="polite"
              >
                {resultError || resultText}
              </div>
            </div>

            <div className="vt-keys vt-keys-fn">
              {fnKeys.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  data-vt-key={`fn-${k.id}`}
                  data-testid={`vt-key-${k.id}`}
                  className={k.cls || ""}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pressKey(k.id)}
                >
                  {k.sub && <small className="vt-key-sub">{k.sub}</small>}
                  <span className={k.id === "a/b" ? "vt-key-frac-glyph" : ""}>
                    {k.id === "a/b" ? (
                      <>
                        <i>a</i>
                        <b />
                        <i>b</i>
                      </>
                    ) : (
                      k.label
                    )}
                  </span>
                </button>
              ))}
            </div>

            <div className="vt-keys vt-keys-nums">
              {numKeys.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  data-vt-key={`num-${k.id}`}
                  data-testid={`vt-key-${k.id}`}
                  className={k.cls || ""}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pressKey(k.id)}
                >
                  {k.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="vt-eq-panel" data-testid="vt-eq-panel">
            <div className="vt-eq-tabs">
              <button
                type="button"
                className={eqSub === "single" ? "is-active" : ""}
                data-vt-key="eq-tab-single"
                onClick={() => {
                  setEqSub("single");
                  setEqOutput(null);
                }}
              >
                Строка (x)
              </button>
              <button
                type="button"
                className={eqSub === "quad" ? "is-active" : ""}
                data-vt-key="eq-tab-quad"
                onClick={() => {
                  setEqSub("quad");
                  setEqOutput(null);
                }}
              >
                ax²+bx+c=0
              </button>
              <button
                type="button"
                className={eqSub === "sys" ? "is-active" : ""}
                data-vt-key="eq-tab-sys"
                onClick={() => {
                  setEqSub("sys");
                  setEqOutput(null);
                }}
              >
                Система
              </button>
            </div>

            {eqSub === "single" && (
              <div className="vt-eq-single">
                <input
                  ref={eqInputRef}
                  type="text"
                  className="vt-eq-input"
                  aria-label="Уравнение с переменной x"
                  data-testid="vt-eq-input"
                  placeholder="Например: x²-5x+6=0"
                  value={eqText}
                  onChange={(e) => setEqText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSolveEq();
                  }}
                />
                <div className="vt-eq-quickkeys">
                  {["x", "x²", "=", "+", "−", "/"].map((tk) => (
                    <button
                      key={tk}
                      type="button"
                      data-vt-key={`eq-ins-${tk}`}
                      onClick={() => {
                        setEqText((prev) => prev + (tk === "x²" ? "²" : tk));
                        eqInputRef.current?.focus();
                      }}
                    >
                      {tk}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-vt-key="eq-clear"
                    onClick={() => {
                      setEqText("");
                      setEqOutput(null);
                    }}
                  >
                    AC
                  </button>
                </div>
              </div>
            )}

            {eqSub === "quad" && (
              <div className="vt-eq-quad">
                <label>
                  <span>a</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="vt-quad-a"
                    value={quadA}
                    onChange={(e) => setQuadA(e.target.value)}
                  />
                </label>
                <label>
                  <span>b</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="vt-quad-b"
                    value={quadB}
                    onChange={(e) => setQuadB(e.target.value)}
                  />
                </label>
                <label>
                  <span>c</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="vt-quad-c"
                    value={quadC}
                    onChange={(e) => setQuadC(e.target.value)}
                  />
                </label>
              </div>
            )}

            {eqSub === "sys" && (
              <div className="vt-eq-sys">
                <div className="vt-sys-sizes">
                  {([2, 3, 4] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={sysN === n ? "is-active" : ""}
                      data-vt-key={`eq-sys-${n}`}
                      data-testid={`vt-sys-size-${n}`}
                      onClick={() => resizeSystem(n)}
                    >
                      {n} неизв.
                    </button>
                  ))}
                </div>
                <div
                  className="vt-sys-grid"
                  data-vt-local=""
                  style={{ gridTemplateColumns: `repeat(${sysN + 1}, minmax(46px, 1fr))` }}
                >
                  {sysCells.map((row, rIdx) => (
                    <Fragment key={rIdx}>
                      {row.map((val, cIdx) => {
                        const vars = ["x", "y", "z", "w"];
                        const placeholder = cIdx < sysN ? vars[cIdx] : "RHS";
                        return (
                          <input
                            key={`${rIdx}-${cIdx}`}
                            type="text"
                            className={cIdx === sysN ? "is-rhs" : ""}
                            aria-label={`Строка ${rIdx + 1}, ${cIdx < sysN ? vars[cIdx] : "свободный член"}`}
                            data-testid={`vt-sys-${rIdx}-${cIdx}`}
                            placeholder={placeholder}
                            value={val}
                            onChange={(e) => {
                              const next = sysCells.map((r) => [...r]);
                              next[rIdx][cIdx] = e.target.value;
                              setSysCells(next);
                            }}
                          />
                        );
                      })}
                    </Fragment>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              className="vt-eq-solve-btn"
              data-vt-key="eq-solve"
              data-testid="vt-eq-solve-btn"
              onClick={handleSolveEq}
            >
              Решить
            </button>

            <div
              className={`vt-eq-result ${eqOutput?.isErr ? "is-err" : ""}`}
              data-testid="vt-eq-result"
              role="status"
            >
              {eqOutput ? (
                <>
                  <div className="vt-eq-result-head">{eqOutput.headline}</div>
                  {eqOutput.details && <div className="vt-eq-result-sub">{eqOutput.details}</div>}
                </>
              ) : (
                <div className="vt-eq-result-sub">
                  Поддерживаются линейные, квадратные уравнения и системы 2–4 неизвестных над ℚ.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {dialog && (
        <div className="vt-inline-dialog-backdrop" onClick={() => setDialog(null)}>
          <div className="vt-inline-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="vt-bar">
              <h2>{dialog === "palette" ? "Цвет калькулятора" : "История вычислений"}</h2>
              <button
                type="button"
                className="vt-round"
                aria-label="Закрыть"
                onClick={() => setDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            {dialog === "palette" ? (
              <div className="vt-skin-list">
                {SKINS.map((s, i) => (
                  <button
                    key={s.label}
                    type="button"
                    className={`vt-pick ${i === skin ? "is-selected" : ""}`}
                    data-testid={`vt-skin-${i}`}
                    onClick={() => {
                      setSkin(i);
                      saveCalcSkin(userCode, i);
                      setDialog(null);
                    }}
                  >
                    <i className="vt-swatch" style={{ background: s.swatch }} />
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="vt-history-list">
                {history.length === 0 ? (
                  <p className="vt-muted-p">Здесь появятся последние 20 вычислений.</p>
                ) : (
                  history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="vt-pick vt-hist-item"
                      onClick={() => {
                        const qVal = hydrateRational(item.exact);
                        setDeg(item.degMode);
                        setAnsRational(qVal);
                        setAnsApprox(item.approx);
                        setLastExact(qVal);
                        setLastApprox(item.approx);
                        setLastIsApprox(item.isApprox);
                        setShowAsDecimal(item.showAsDecimal);
                        setResultText(item.resultText);
                        setResultError(null);
                        setExprState({
                          root: item.exprText ? [{ kind: "text", value: item.exprText }] : [],
                          cursor: { path: [], offset: item.exprText.length },
                        });
                        setFinished(false);
                        setMode("calc");
                        setDialog(null);
                      }}
                    >
                      <span className="vt-hist-expr">{item.exprText}</span>
                      <b className="vt-hist-res">{item.resultText}</b>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
