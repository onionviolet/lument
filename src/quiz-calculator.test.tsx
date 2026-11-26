import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import QuizCalculator, { allowedCalculatorModes, calculateScratch } from "./QuizCalculator";

describe("offline scratch arithmetic", () => {
  it.each([
    ["2+3", "5"], ["2-5", "-3"], ["-3 * -2", "6"], ["5/2", "2.5"],
    [".5 + 1.25", "1.75"], ["2+3*4", "14"], ["(2+3)*4", "20"],
    ["2*-3", "-6"], ["5--2", "7"], ["-(2 + 3)", "-5"],
    ["8÷2×3−1", "11"], ["0.1+0.2", "0.3"], ["1/3", "0.333333333333"],
    ["1e3+2", "1002"], ["-0", "0"],
  ])("calculates %s", (expression, result) => expect(calculateScratch(expression)).toBe(result));

  it.each(["1/0", "1/-0", "1/(2-2)"])("reports division by zero for %s", (text) => {
    expect(() => calculateScratch(text)).toThrow("Cannot divide by zero");
  });

  it.each(["", "1+", "(1+2", "1+2)", "2(3)", "2**3", "Math.PI", "alert(1)", "1;2", "2%1", "1,000", "1..2"])("rejects unsupported or incomplete input %s", (text) => {
    expect(() => calculateScratch(text)).toThrow();
  });

  it("bounds expression length, nesting and overflow", () => {
    expect(() => calculateScratch("1".repeat(257))).toThrow("256");
    expect(() => calculateScratch("(".repeat(34) + "1" + ")".repeat(34))).toThrow("nested");
    expect(() => calculateScratch("1e309")).toThrow("too large");
    expect(() => calculateScratch("1e308*10")).toThrow("too large");
  });

  it("starts closed with an accessible independent toggle", () => {
    const html = renderToStaticMarkup(<QuizCalculator />);
    expect(html).toContain("Show calculator");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('type="button"');
    expect(html).not.toContain("Calculator expression");
  });

  it("offers only the author-allowed tier and lower modes", () => {
    expect(allowedCalculatorModes("basic")).toEqual(["basic"]);
    expect(allowedCalculatorModes("scientific")).toEqual(["basic", "scientific"]);
    expect(allowedCalculatorModes("graphing")).toEqual(["basic", "scientific", "graphing"]);
    expect(() => calculateScratch("sin(30)")).toThrow();
    expect(() => calculateScratch("2^3")).toThrow();
  });
});
