import { describe, expect, it } from "vitest";
import { compileScientificExpression, formatCalculatorResult } from "./calculator-math";

const evaluate = (text: string, angle: "rad" | "deg" = "rad") => compileScientificExpression(text)(0, angle);
describe("bounded scientific expressions", () => {
  it.each([
    ["2+3*4", 14], ["2^3^2", 512], ["-2^2", -4], ["(-2)^2", 4], ["2^-3", 0.125],
    ["2*-3^2", -18], ["-(2+3)", -5], ["sqrt(9)+abs(-4)", 7], ["log(1000)", 3],
    ["ln(e)", 1], ["exp(0)", 1], ["sin(pi/2)", 1], ["cos(0)", 1], ["tan(pi/4)", 1],
    ["asin(1)", Math.PI / 2], ["acos(0)", Math.PI / 2], ["atan(1)", Math.PI / 4],
    ["SIN(π/2)", 1], ["1e-3 × 2", 0.002], ["2÷.5−1", 3],
  ])("evaluates %s", (text, expected) => expect(evaluate(text)).toBeCloseTo(expected, 10));

  it("uses degrees for trig arguments and inverse trig results", () => {
    expect(evaluate("sin(30)", "deg")).toBeCloseTo(0.5, 12);
    expect(evaluate("cos(60)", "deg")).toBeCloseTo(0.5, 12);
    expect(evaluate("tan(45)", "deg")).toBeCloseTo(1, 12);
    expect(evaluate("asin(.5)", "deg")).toBeCloseTo(30, 12);
    expect(evaluate("acos(.5)", "deg")).toBeCloseTo(60, 12);
    expect(evaluate("atan(1)", "deg")).toBeCloseTo(45, 12);
  });

  it("compiles once for repeated independent graph samples and angle changes", () => {
    const f = compileScientificExpression("x^2 + sin(x)", true);
    expect(f(0)).toBe(0);
    expect(f(30, "deg")).toBeCloseTo(900.5, 10);
    expect(f(-2)).toBeCloseTo(4 + Math.sin(-2), 10);
    expect(f(0)).toBe(0);
    expect(() => compileScientificExpression("x+1")).toThrow("graphing");
    expect(() => f(Infinity)).toThrow("finite x");
  });

  it.each(["1/0", "sqrt(-1)", "ln(0)", "log(-1)", "asin(2)", "acos(-2)", "(-2)^.5", "exp(1000)", "1e308*10"])("rejects non-real or nonfinite results from %s", (text) => {
    expect(() => evaluate(text)).toThrow();
  });

  it("reports tangent asymptotes in radians and degrees", () => {
    expect(() => evaluate("tan(90)", "deg")).toThrow("undefined");
    expect(() => evaluate("tan(pi/2)")).toThrow("undefined");
    expect(evaluate("tan(89)", "deg")).toBeGreaterThan(50);
  });

  it.each(["", "1+", "(1+2", "sin(1", "sin 1", "2x", "2pi", "2**3", "x=1", "alert(1)", "Math.sin(0)", "sin(0,1)", "unknown(1)", "1;2", "1e309", "."])("rejects incomplete or unsupported syntax %s", (text) => {
    expect(() => compileScientificExpression(text, true)).toThrow();
  });

  it("enforces character, token and nesting budgets", () => {
    expect(() => compileScientificExpression("1".repeat(257))).toThrow("256");
    expect(() => compileScientificExpression("1+".repeat(64) + "1")).toThrow("fewer calculation");
    expect(() => compileScientificExpression("(".repeat(34) + "1" + ")".repeat(34))).toThrow("nested");
    expect(() => compileScientificExpression("-".repeat(34) + "1")).toThrow("nested");
  });

  it("keeps evaluator failures local to one sample", () => {
    const f = compileScientificExpression("1/x", true);
    expect(() => f(0)).toThrow("divide by zero");
    expect(f(2)).toBe(0.5);
    expect(formatCalculatorResult(f(3))).toBe("0.333333333333");
  });
});
