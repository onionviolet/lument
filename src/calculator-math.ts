export type CalculatorAngle = "rad" | "deg";
const MAX_LENGTH = 256;
const MAX_TOKENS = 128;
const MAX_NODES = 128;
const MAX_DEPTH = 32;
const functions = ["sin", "cos", "tan", "asin", "acos", "atan", "sqrt", "log", "ln", "exp", "abs"] as const;
type FunctionName = typeof functions[number];
type Node = { type: "number"; value: number } | { type: "x" } |
  { type: "unary"; sign: number; value: Node } |
  { type: "binary"; op: string; left: Node; right: Node } |
  { type: "function"; name: FunctionName; value: Node };

// Grammar: + - * / ^, unary signs, explicit multiplication, parentheses,
// one-argument whitelisted functions, pi/e, and optionally x. Powers associate
// right and bind tighter than unary minus: -2^2 = -4; 2^-3 = 0.125.
// Compilation is capped at 256 characters, 128 tokens/nodes and 32 nested
// grammar levels. Evaluation visits at most 128 nodes and accepts finite reals.
export function compileScientificExpression(input: string, allowVariable = false): (x: number, angle?: CalculatorAngle) => number {
  if (!input.trim()) throw new Error("Enter a calculation first.");
  if (input.length > MAX_LENGTH) throw new Error("Use an expression of 256 characters or fewer.");
  const text = input.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/π/g, "pi");
  const tokens: string[] = [];
  let at = 0;
  while (at < text.length) {
    if (/\s/.test(text[at])) { at++; continue; }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(at));
    const name = /^[a-zA-Z]+/.exec(text.slice(at));
    const token = number?.[0] ?? name?.[0] ?? (/[+*/^()\-]/.test(text[at]) ? text[at] : undefined);
    if (!token) throw new Error("Use numbers, named functions and +, −, ×, ÷ or ^.");
    tokens.push(token.toLowerCase());
    if (tokens.length > MAX_TOKENS) throw new Error("Use fewer calculation steps.");
    at += token.length;
  }
  let position = 0, nodes = 0;
  const node = (value: Node): Node => {
    if (++nodes > MAX_NODES) throw new Error("Use fewer calculation steps.");
    return value;
  };
  const depthCheck = (depth: number) => {
    if (depth > MAX_DEPTH) throw new Error("Use fewer nested signs, functions or parentheses.");
  };
  function primary(depth: number): Node {
    depthCheck(depth);
    const token = tokens[position++];
    if (token === "(") {
      const value = sum(depth + 1);
      if (tokens[position++] !== ")") throw new Error("Close each opening parenthesis.");
      return value;
    }
    if (token && /^(?:\d|\.)/.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new Error("The number is too large.");
      return node({ type: "number", value });
    }
    if (token === "pi" || token === "e") return node({ type: "number", value: token === "pi" ? Math.PI : Math.E });
    if (token === "x") {
      if (!allowVariable) throw new Error("Use x in graphing mode.");
      return node({ type: "x" });
    }
    if (functions.includes(token as FunctionName)) {
      if (tokens[position++] !== "(") throw new Error("Use function parentheses, for example sin(30).");
      const value = sum(depth + 1);
      if (tokens[position++] !== ")") throw new Error("Close each function parenthesis.");
      return node({ type: "function", name: token as FunctionName, value });
    }
    throw new Error("Enter a number, constant or named function at each step.");
  }
  function power(depth: number): Node {
    const left = primary(depth);
    if (tokens[position] !== "^") return left;
    position++;
    return node({ type: "binary", op: "^", left, right: unary(depth + 1) });
  }
  function unary(depth: number): Node {
    depthCheck(depth);
    if (tokens[position] === "+" || tokens[position] === "-") {
      const sign = tokens[position++] === "-" ? -1 : 1;
      return node({ type: "unary", sign, value: unary(depth + 1) });
    }
    return power(depth);
  }
  function product(depth: number): Node {
    let left = unary(depth);
    while (tokens[position] === "*" || tokens[position] === "/") {
      const op = tokens[position++];
      left = node({ type: "binary", op, left, right: unary(depth) });
    }
    return left;
  }
  function sum(depth: number): Node {
    let left = product(depth);
    while (tokens[position] === "+" || tokens[position] === "-") {
      const op = tokens[position++];
      left = node({ type: "binary", op, left, right: product(depth) });
    }
    return left;
  }
  const root = sum(0);
  if (position !== tokens.length) throw new Error("Separate values with an operator; check your parentheses.");
  return (x, angle = "rad") => {
    if (allowVariable && !Number.isFinite(x)) throw new Error("Use a finite x value.");
    if (angle !== "rad" && angle !== "deg") throw new Error("Choose radians or degrees.");
    let visits = 0;
    function evaluate(part: Node): number {
      if (++visits > MAX_NODES) throw new Error("Use fewer calculation steps.");
      let value: number;
      if (part.type === "number") return part.value;
      if (part.type === "x") return x;
      if (part.type === "unary") value = part.sign * evaluate(part.value);
      else if (part.type === "binary") {
        const left = evaluate(part.left), right = evaluate(part.right);
        if (part.op === "/" && right === 0) throw new Error("Cannot divide by zero.");
        value = part.op === "+" ? left + right : part.op === "-" ? left - right :
          part.op === "*" ? left * right : part.op === "/" ? left / right : Math.pow(left, right);
      } else {
        const input = evaluate(part.value), radians = angle === "deg" ? input * Math.PI / 180 : input;
        switch (part.name) {
          case "sin": value = Math.sin(radians); break;
          case "cos": value = Math.cos(radians); break;
          case "tan":
            if (Math.abs(Math.cos(radians)) < 1e-12) throw new Error("Tangent is undefined at this angle.");
            value = Math.tan(radians); break;
          case "asin": value = Math.asin(input) * (angle === "deg" ? 180 / Math.PI : 1); break;
          case "acos": value = Math.acos(input) * (angle === "deg" ? 180 / Math.PI : 1); break;
          case "atan": value = Math.atan(input) * (angle === "deg" ? 180 / Math.PI : 1); break;
          case "sqrt": value = Math.sqrt(input); break;
          case "log": value = Math.log10(input); break;
          case "ln": value = Math.log(input); break;
          case "exp": value = Math.exp(input); break;
          case "abs": value = Math.abs(input); break;
        }
      }
      if (!Number.isFinite(value)) throw new Error("The result is not a finite real number; check the function's domain or size.");
      return value;
    }
    return evaluate(root);
  };
}

export const formatCalculatorResult = (value: number) => String(Number(value.toPrecision(12)));
