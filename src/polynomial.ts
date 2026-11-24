// A bounded parser for univariate integer polynomials in x. Coefficient
// comparison is exact. Input never runs as JavaScript.
export const POLYNOMIAL_DEGREE = 8;
type Polynomial = bigint[];
const constant = (value: bigint): Polynomial => [value];

function normalize(coefficients: Polynomial): Polynomial {
  while (coefficients.length > 1 && coefficients.at(-1) === 0n)
    coefficients.pop();
  if (coefficients.length > POLYNOMIAL_DEGREE + 1)
    throw new Error("Polynomial degree is too high.");
  return coefficients;
}

function add(a: Polynomial, b: Polynomial, sign: bigint) {
  return normalize(Array.from({ length: Math.max(a.length, b.length) },
    (_, index) => (a[index] ?? 0n) + sign * (b[index] ?? 0n)));
}

function multiply(a: Polynomial, b: Polynomial) {
  const result = Array<bigint>(a.length + b.length - 1).fill(0n);
  a.forEach((left, i) => b.forEach((right, j) => result[i + j] += left * right));
  return normalize(result);
}

export function polynomialCoefficients(input: string): Polynomial | undefined {
  if (input.length > 128) return;
  const text = input.trim().replaceAll("−", "-").replace(/[×·]/g, "*");
  const tokens = text.match(/\d+|x|[()+*^-]|\S/g) ?? [];
  let cursor = 0;
  const peek = () => tokens[cursor];
  const take = () => tokens[cursor++];

  function atom(): Polynomial {
    const token = take();
    if (token === "(") {
      const result = sum();
      if (take() !== ")") throw new Error("Missing closing parenthesis.");
      return result;
    }
    if (token === "x") return [0n, 1n];
    if (token && /^\d+$/.test(token)) return constant(BigInt(token));
    throw new Error("Expected x, an integer, or parentheses.");
  }

  function power(): Polynomial {
    const base = atom();
    if (peek() !== "^") return base;
    take();
    const token = take();
    const exponent = Number(token);
    if (!token || !/^\d+$/.test(token) || exponent > POLYNOMIAL_DEGREE)
      throw new Error("Expected a whole-number exponent from 0 to 8.");
    if (exponent === 0 && base.length === 1 && base[0] === 0n)
      throw new Error("Zero to the zero power is undefined.");
    let result = constant(1n);
    for (let index = 0; index < exponent; index++) result = multiply(result, base);
    return result;
  }

  function signed(): Polynomial {
    if (peek() === "+") {
      take();
      return signed();
    }
    if (peek() === "-") {
      take();
      return signed().map((coefficient) => -coefficient);
    }
    return power();
  }

  function product(): Polynomial {
    let result = signed();
    while (peek() === "*" || peek() === "x" || peek() === "(") {
      if (peek() === "*") take();
      result = multiply(result, signed());
    }
    return result;
  }

  function sum(): Polynomial {
    let result = product();
    while (peek() === "+" || peek() === "-") {
      const sign = take() === "-" ? -1n : 1n;
      result = add(result, product(), sign);
    }
    return result;
  }

  try {
    const result = sum();
    return cursor === tokens.length ? result : undefined;
  } catch {
    return undefined;
  }
}

export function equivalentPolynomials(expected: string, actual: string) {
  const key = polynomialCoefficients(expected), response = polynomialCoefficients(actual);
  return !!key && !!response && key.length === response.length &&
    key.every((coefficient, index) => coefficient === response[index]);
}
