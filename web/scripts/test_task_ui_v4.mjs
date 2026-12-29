import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, "..");
const esbuild = path.join(webDir, "node_modules", "esbuild", "bin", "esbuild");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "valent-v4-unit-"));

function loadTsModule(relPath) {
  const out = path.join(tmpDir, path.basename(relPath, ".ts") + ".mjs");
  execFileSync(
    process.execPath,
    [
      esbuild,
      path.join(webDir, relPath),
      "--bundle",
      "--platform=node",
      "--format=esm",
      `--outfile=${out}`,
    ],
    { stdio: "inherit" }
  );
  return import(`file:///${out.replace(/\\/g, "/")}`);
}

try {
  const math = await loadTsModule("src/taskUi/mathEngine.ts");
  const frac = await loadTsModule("src/taskUi/fractionTree.ts");
  const periodic = await loadTsModule("src/taskUi/periodicData.ts");

  // 1. ValentKit/math/check.mjs parity cases + exact round trips
  const exactCases = {
    "1/3+1/6": "1/2",
    "1/(2+1/3)": "3/7",
    "0,1+0.2": "3/10",
    "(1/3)^-2": "9",
    "1.2×10^−3": "3/2500",
    "-2²": "-4",
    "6/(-8)": "-3/4",
    "(5/3)/(2/7)": "35/6",
    "2(1+2)": "6",
    "1e-8": "1/100000000",
  };
  for (const [expr, expected] of Object.entries(exactCases)) {
    assert.equal(math.formatRational(math.exact(expr)), expected, `exact(${expr})`);
  }
  for (const bad of ["1/0", "1/", "3 5", "0^0", "2^99999", "alert(1)", "x", "1.2.3", "2+()"]) {
    assert.throws(() => math.exact(bad), `exact(${bad}) should throw`);
  }
  assert.equal(math.decimal(math.exact("-1/6"), 4), "-0.1667");
  assert.equal(math.decimal(math.exact("1/8")), "0.125");

  // 2. Scientific evaluator cases from 02-ENGINE.md
  const r1 = math.evaluateCalcExpression("1/3+1/6", { deg: true });
  assert.equal(r1.ok, true);
  assert.equal(r1.displayExact, "1/2");
  assert.equal(r1.displayDecimal, "0,5");
  assert.equal(r1.isApprox, false);

  const rAns = math.evaluateCalcExpression("Ans×6", { deg: true, ans: r1.exact });
  assert.equal(rAns.ok, true);
  assert.equal(rAns.displayExact, "3");

  const rSin = math.evaluateCalcExpression("sin(30)", { deg: true });
  assert.equal(rSin.ok, true);
  assert.equal(rSin.displayExact, "1/2");
  assert.equal(rSin.displayDecimal, "0,5");
  assert.equal(rSin.isApprox, false);

  const rLog = math.evaluateCalcExpression("log(1000)", { deg: true });
  assert.equal(rLog.ok, true);
  assert.equal(rLog.displayExact, "3");
  assert.equal(rLog.isApprox, false);

  const rSci = math.evaluateCalcExpression("1,2×10^-3", { deg: true });
  assert.equal(rSci.ok, true);
  assert.equal(rSci.displayDecimal, "0,0012");

  const rSqrt = math.evaluateCalcExpression("sqrt(9/16)", { deg: true });
  assert.equal(rSqrt.ok, true);
  assert.equal(rSqrt.displayExact, "3/4");
  assert.equal(rSqrt.isApprox, false);

  const rTan90 = math.evaluateCalcExpression("tan(90)", { deg: true });
  assert.equal(rTan90.ok, false);

  const rNegSqrt = math.evaluateCalcExpression("sqrt(-1)", { deg: true });
  assert.equal(rNegSqrt.ok, false);

  // 3. Equations & systems
  const eqCases = {
    "2x+1=5": "2",
    "x/3=1/2": "3/2",
    "x²-5x+6=0": "2,3",
    "(x-1)^2=0": "1",
    "2(x+1)=2x+2": "all",
    "x=x+2": "none",
    "x^2+1=0": "none",
    "x²=2": "radical",
  };
  for (const [eq, exp] of Object.entries(eqCases)) {
    const r = math.solveEquation(eq);
    const got = r.values ? r.values.map(math.formatRational).join(",") : r.kind;
    assert.equal(got, exp, `solve(${eq})`);
  }
  assert.equal(math.formatRational(math.solveEquation("2x²=1").radicand), "1/2");
  for (const bad of ["1/x=2", "3=2=1", "x^3=1", "x="]) {
    assert.throws(() => math.solveEquation(bad), `solve(${bad}) should throw`);
  }

  const sys = (rows) => math.solveSystem(rows.map((r) => r.split(" ")));
  assert.equal(sys(["1 1 4", "1 -1 1"]).values.map(math.formatRational).join(","), "5/2,3/2");
  assert.equal(sys(["0 1 0 2", "1 0 0 1", "0 0 1 3"]).values.map(math.formatRational).join(","), "1,2,3");
  assert.equal(sys(["1 0 0 0 1", "0 1 0 0 2", "0 0 1 0 3", "1 1 1 1 10"]).values.map(math.formatRational).join(","), "1,2,3,4");
  assert.equal(sys(["1 2 3", "2 4 6"]).kind, "infinite");
  assert.equal(sys(["1 2 3", "2 4 7"]).kind, "none");

  for (let i = -20; i <= 20; i++) {
    for (let j = 1; j <= 20; j++) {
      assert.equal(math.formatRational(math.exact(`(${i}/${j})*${j}`)), String(i));
    }
  }

  // 4. Nested fraction editor tree
  let st = frac.createEmptyExprState();
  st = frac.insertText(st, "1");
  st = frac.insertFraction(st); // lifts 1 into num, cursor in den
  st = frac.insertText(st, "2+");
  st = frac.insertText(st, "1");
  st = frac.insertFraction(st); // nested 1/den inside den
  st = frac.insertText(st, "3");
  const serialized = frac.serializeToExpr(st.root);
  const nestedRes = math.evaluateCalcExpression(serialized, { deg: true });
  assert.equal(nestedRes.ok, true);
  assert.equal(nestedRes.displayExact, "3/7", `nested ${serialized} => 3/7`);

  // Empty denominator must error cleanly
  let emptyFrac = frac.insertFraction(frac.createEmptyExprState());
  emptyFrac = frac.insertText(emptyFrac, "5");
  assert.throws(() => frac.serializeToExpr(emptyFrac.root));

  // 5. Periodic table dataset checks
  assert.equal(periodic.PERIODIC_ELEMENTS.length, 118);
  const zSet = new Set(periodic.PERIODIC_ELEMENTS.map((e) => e.z));
  assert.equal(zSet.size, 118);
  const he = periodic.ELEMENT_BY_Z.get(2);
  assert.equal(he.group18, 18);
  const tc = periodic.ELEMENT_BY_Z.get(43);
  assert.equal(tc.mass, null);
  assert.equal(periodic.formatElementMass(tc, true), "—");
  const og = periodic.ELEMENT_BY_Z.get(118);
  assert.equal(og.mass, null);
  assert.equal(periodic.formatElementMass(og, false), "—");
  const cl = periodic.ELEMENT_BY_Z.get(17);
  assert.equal(periodic.formatElementMass(cl, true), "35,5");
  const fe = periodic.ELEMENT_BY_Z.get(26);
  const ox = periodic.ELEMENT_BY_Z.get(8);
  const fe2o = math.evaluateCalcExpression(
    `${periodic.formatElementMass(fe, true)}×2+${periodic.formatElementMass(ox, true)}`,
    { deg: true }
  );
  assert.equal(fe2o.displayExact, "128");
  const iodineHits = periodic.searchPeriodicElements("йод");
  assert.equal(iodineHits[0]?.symbol, "I");

  console.log("PASS taskUi v4 unit tests (exact math, 820 round trips, sci eval, equations, systems, nested fractions, 118-element table)");
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
