import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { CalculatorPermission } from "./assessment";
import { compileScientificExpression, formatCalculatorResult, type CalculatorAngle } from "./calculator-math";
import QuizGraph from "./QuizGraph";
import "./QuizCalculator.css";

// A bounded arithmetic grammar, with no JavaScript evaluation or network use.
// Multiplication and division precede addition and subtraction.
export function calculateScratch(expression: string): string {
  if (expression.length > 256) throw new Error("Use an expression of 256 characters or fewer.");
  const text = expression.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
  let at = 0;
  const skip = () => { while (/\s/.test(text[at] ?? "") && at < text.length) at++; };
  const fail = () => { throw new Error("Enter numbers with +, −, × or ÷. Parentheses are allowed."); };
  function primary(depth: number): number {
    if (depth > 32) throw new Error("Use fewer nested signs or parentheses.");
    skip();
    if (text[at] === "+" || text[at] === "-") {
      const sign = text[at++] === "-" ? -1 : 1;
      return sign * primary(depth + 1);
    }
    if (text[at] === "(") {
      at++;
      const value = sum(depth + 1);
      skip();
      if (text[at++] !== ")") return fail();
      return value;
    }
    const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(at));
    if (!match) return fail();
    at += match[0].length;
    const number = Number(match[0]);
    if (!Number.isFinite(number)) throw new Error("The number is too large.");
    return number;
  }
  function product(depth: number): number {
    let value = primary(depth);
    skip();
    while (text[at] === "*" || text[at] === "/") {
      const op = text[at++], next = primary(depth);
      if (op === "/" && next === 0) throw new Error("Cannot divide by zero.");
      value = op === "*" ? value * next : value / next;
      if (!Number.isFinite(value)) throw new Error("The result is too large.");
      skip();
    }
    return value;
  }
  function sum(depth: number): number {
    let value = product(depth);
    skip();
    while (text[at] === "+" || text[at] === "-") {
      const op = text[at++], next = product(depth);
      value = op === "+" ? value + next : value - next;
      if (!Number.isFinite(value)) throw new Error("The result is too large.");
      skip();
    }
    return value;
  }
  if (!text.trim()) throw new Error("Enter a calculation first.");
  const result = sum(0);
  skip();
  if (at !== text.length) return fail();
  return String(Number(result.toPrecision(12)));
}

const keys = [
  ["7", "7"], ["8", "8"], ["9", "9"], ["÷", "Divide"],
  ["4", "4"], ["5", "5"], ["6", "6"], ["×", "Multiply"],
  ["1", "1"], ["2", "2"], ["3", "3"], ["−", "Subtract"],
  ["0", "0"], [".", "Decimal point"], ["=", "Calculate result"], ["+", "Add"],
];

const scientificKeys = [
  ["sin", "sin(", "Sine (sin)"], ["cos", "cos(", "Cosine (cos)"], ["tan", "tan(", "Tangent (tan)"], ["^", "^", "Power"],
  ["asin", "asin(", "Inverse sine (asin)"], ["acos", "acos(", "Inverse cosine (acos)"], ["atan", "atan(", "Inverse tangent (atan)"], ["√", "sqrt(", "Square root"],
  ["log", "log(", "Base 10 logarithm (log)"], ["ln", "ln(", "Natural logarithm (ln)"], ["exp", "exp(", "Exponential (exp)"], ["abs", "abs(", "Absolute value"],
  ["π", "pi", "Pi"], ["e", "e", "Euler's number"],
];
const modes: CalculatorPermission[] = ["basic", "scientific", "graphing"];
export const allowedCalculatorModes = (permission: CalculatorPermission) =>
  modes.filter((candidate) => modes.indexOf(candidate) <= modes.indexOf(permission));
const modeLabel = { basic: "Basic", scientific: "Scientific", graphing: "Graphing" };
type Scratch = { expression: string; result?: string; error: string };

export default function QuizCalculator({ permission = "basic" }: { permission?: CalculatorPermission }) {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const [selectedMode, setSelectedMode] = useState<CalculatorPermission>(permission);
  const mode = modes.indexOf(selectedMode) <= modes.indexOf(permission) ? selectedMode : permission;
  const arithmeticMode = mode === "basic" ? "basic" : "scientific";
  const [scratch, setScratch] = useState<Record<"basic" | "scientific", Scratch>>({
    basic: { expression: "", error: "" }, scientific: { expression: "", error: "" },
  });
  const { expression, result, error } = scratch[arithmeticMode];
  const [angle, setAngle] = useState<CalculatorAngle>("rad");
  const input = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => { if (open && mode !== "graphing") input.current?.focus(); }, [open, mode]);
  function edit(next: string) {
    setScratch((previous) => ({ ...previous, [arithmeticMode]: { expression: next.slice(0, 256), error: "" } }));
  }
  function calculate() {
    let next: Scratch;
    try { next = { expression, result: arithmeticMode === "basic" ? calculateScratch(expression)
      : formatCalculatorResult(compileScientificExpression(expression)(0, angle)), error: "" }; }
    catch (e) { next = { expression, error: (e as Error).message }; }
    setScratch((previous) => ({ ...previous, [arithmeticMode]: next }));
    input.current?.focus();
  }
  function insert(value: string) {
    const field = input.current;
    const start = field?.selectionStart ?? expression.length;
    const end = field?.selectionEnd ?? start;
    flushSync(() => edit(expression.slice(0, start) + value + expression.slice(end)));
    field?.focus();
    field?.setSelectionRange(start + value.length, start + value.length);
  }
  function erase() {
    const field = input.current;
    const start = field?.selectionStart ?? expression.length;
    const end = field?.selectionEnd ?? start;
    const from = start === end ? Math.max(0, start - 1) : start;
    flushSync(() => edit(expression.slice(0, from) + expression.slice(end)));
    field?.focus();
    field?.setSelectionRange(from, from);
  }
  return <div className={"quiz-calculator" + (mode === "graphing" ? " quiz-calculator-graphing" : "")}
    onKeyDownCapture={(event) => {
      if (event.key === "Escape" && !event.nativeEvent.isComposing && open) {
        event.stopPropagation(); event.preventDefault(); setOpen(false); toggle.current?.focus();
      }
    }} onKeyDown={(event) => event.stopPropagation()} onKeyUp={(event) => event.stopPropagation()}>
    <button type="button" ref={toggle} aria-expanded={open} aria-controls={everOpened ? id : undefined}
      onClick={() => { setEverOpened(true); setOpen(!open); }}>
      {open ? "Hide calculator" : "Show calculator"}
    </button>
    {everOpened && <section id={id} hidden={!open} className="quiz-calculator-panel" aria-label="Scratch calculator">
      <h3>Scratch calculator</h3>
      {permission !== "basic" && <label>Calculator mode<select aria-label="Calculator mode" value={mode}
        onChange={(event) => setSelectedMode(event.target.value as CalculatorPermission)}>
        {allowedCalculatorModes(permission)
          .map((candidate) => <option key={candidate} value={candidate}>{modeLabel[candidate]}</option>)}
      </select></label>}
      {mode !== "basic" && <label>Angle unit<select aria-label="Angle unit" value={angle} onChange={(event) => {
        setAngle(event.target.value as CalculatorAngle);
        setScratch((previous) => ({ ...previous, scientific: { expression: previous.scientific.expression, error: "" } }));
      }}><option value="rad">Radians</option><option value="deg">Degrees</option></select></label>}
      <div hidden={mode === "graphing"}>
      <p className="muted small">{mode === "scientific" ? "Use ^ for powers and parentheses after functions. " : "Use +, −, × and ÷. "}
        Enter calculates; Escape closes. Results use up to 12 significant digits.</p>
      <label>Calculator expression
        <input ref={input} type="text" inputMode="text" autoComplete="off" autoCapitalize="off" spellCheck={false}
          maxLength={256} value={expression} onChange={(event) => edit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); calculate(); }
          }} />
      </label>
      <output aria-label="Calculator result" aria-live="polite">{result === undefined ? "No result yet" : result}</output>
      {error && <p className="error" role="alert">{error}</p>}
      {mode === "scientific" && <div className="quiz-calculator-keys quiz-calculator-functions" aria-label="Scientific functions">
        {scientificKeys.map(([text, value, label]) => <button type="button" key={text} aria-label={label}
          onClick={() => insert(value)}>{text}</button>)}
      </div>}
      <div className="quiz-calculator-keys" aria-label="Calculator keypad">
        {keys.map(([value, label]) => <button type="button" key={value} aria-label={label}
          onClick={() => value === "=" ? calculate() : insert(value)}>{value}</button>)}
      </div>
      <div className="quiz-calculator-actions">
        <button type="button" aria-label="Open parenthesis" onClick={() => insert("(")}>(</button>
        <button type="button" aria-label="Close parenthesis" onClick={() => insert(")")}>)</button>
        <button type="button" onClick={erase}>Backspace</button>
        <button type="button" onClick={() => { edit(""); input.current?.focus(); }}>Clear calculator</button>
      </div>
      </div>
      {permission === "graphing" && <div hidden={mode !== "graphing"}><QuizGraph angle={angle} /></div>}
    </section>}
  </div>;
}
