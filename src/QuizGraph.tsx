import { useId, useMemo, useState } from "react";
import { compileScientificExpression } from "./calculator-math";
import "./QuizGraph.css";

export type GraphViewport = { xMin: number; xMax: number; yMin: number; yMax: number };
type Point = { x: number; y: number };
export type GraphSegment = { a: Point; b: Point };
const defaults: GraphViewport = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
const MAX_EVALUATIONS = 4097;
const MAX_EXPRESSION = 256;

export function compileGraphFunction(expression: string) {
  if (!expression.trim()) return { empty: true, error: undefined, evaluate: undefined };
  try { return { evaluate: compileScientificExpression(expression, true), error: undefined }; }
  catch (error) { return { error: (error as Error).message, evaluate: undefined }; }
}

export function graphPath(segments: GraphSegment[], px: (x: number) => number, py: (y: number) => number) {
  let path = "", previous: Point | undefined;
  for (const { a, b } of segments) {
    if (!previous || previous.x !== a.x || previous.y !== a.y) path += `M${px(a.x).toFixed(3)},${py(a.y).toFixed(3)}`;
    path += `L${px(b.x).toFixed(3)},${py(b.y).toFixed(3)}`;
    previous = b;
  }
  return path;
}

export function validGraphViewport(v: GraphViewport) {
  return Object.values(v).every((n) => Number.isFinite(n) && Math.abs(n) <= 1_000_000)
    && v.xMax - v.xMin >= 0.000001 && v.yMax - v.yMin >= 0.000001;
}

// Midpoints are checked before joining endpoints. Curved or undefined intervals
// refine four times, then remain gaps rather than drawing across a possible pole.
// This is a bounded numerical sketch, not a proof that a function is continuous.
export function sampleGraph(evaluate: (x: number) => number, view: GraphViewport, intervals = 128) {
  const segments: GraphSegment[] = [];
  const values = new Map<number, number | undefined>();
  if (!validGraphViewport(view)) return { segments, evaluations: 0, limited: false };
  const count = Math.max(8, Math.min(128, Math.floor(intervals) || 128));
  let limited = false;
  function at(x: number) {
    if (values.has(x)) return values.get(x);
    if (values.size >= MAX_EVALUATIONS) { limited = true; return undefined; }
    let y: number | undefined;
    try { const result = evaluate(x); if (Number.isFinite(result)) y = result; } catch { /* Undefined at this x. */ }
    values.set(x, y);
    return y;
  }
  function interval(left: number, right: number, depth: number) {
    const middle = left + (right - left) / 2;
    const a = at(left), b = at(right), m = at(middle);
    if (a === undefined && b === undefined && m === undefined) return;
    const error = a === undefined || b === undefined || m === undefined
      ? Infinity : Math.abs(m - (a / 2 + b / 2));
    if (error > (view.yMax - view.yMin) * 0.025) {
      if (depth < 4) { interval(left, middle, depth + 1); interval(middle, right, depth + 1); }
      return;
    }
    if (a !== undefined && b !== undefined) {
      if ((a > view.yMax && b > view.yMax) || (a < view.yMin && b < view.yMin)) return;
      segments.push({ a: { x: left, y: a }, b: { x: right, y: b } });
    }
  }
  for (let i = 0; i < count; i++) interval(
    view.xMin + (view.xMax - view.xMin) * i / count,
    view.xMin + (view.xMax - view.xMin) * (i + 1) / count, 0,
  );
  return { segments, evaluations: values.size, limited };
}

function displayNumber(n: number | undefined) {
  return n === undefined || !Number.isFinite(n) ? "Undefined" : Number(n.toPrecision(7)).toString();
}

export default function QuizGraph({ angle = "rad" }: { angle?: "rad" | "deg" }) {
  const [expressions, setExpressions] = useState(["", ""]);
  const [bounds, setBounds] = useState({ xMin: "-10", xMax: "10", yMin: "-10", yMax: "10" });
  const clipId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const view = Object.fromEntries(Object.entries(bounds).map(([key, value]) => [key, value.trim() ? Number(value) : NaN])) as GraphViewport;
  const valid = validGraphViewport(view);
  const compiled = useMemo(() => expressions.map(compileGraphFunction), [expressions]);
  const plots = useMemo(() => compiled.map((fn) => fn.evaluate && valid
    ? sampleGraph((x) => fn.evaluate!(x, angle), view) : undefined),
  [compiled, angle, valid, view.xMin, view.xMax, view.yMin, view.yMax]);
  const hasFunction = compiled.some((fn) => !!fn.evaluate);
  const width = 640, height = 640, padding = 88;
  const px = (x: number) => padding + (x - view.xMin) / (view.xMax - view.xMin) * (width - padding * 2);
  const py = (y: number) => padding + (view.yMax - Math.max(view.yMin - (view.yMax - view.yMin), Math.min(view.yMax + (view.yMax - view.yMin), y))) / (view.yMax - view.yMin) * (height - padding * 2);
  const table = valid && hasFunction ? Array.from({ length: 11 }, (_, i) => {
    const x = view.xMin + (view.xMax - view.xMin) * i / 10;
    return { x, values: compiled.map((fn) => {
      if (!fn.evaluate) return undefined;
      try { const y = fn.evaluate(x, angle); return Number.isFinite(y) ? y : undefined; } catch { return undefined; }
    }) };
  }) : [];
  return <section className="quiz-graph" aria-label="Scratch graph" onKeyDown={(event) => event.stopPropagation()} onKeyUp={(event) => event.stopPropagation()}>
    <h3>Scratch graph</h3>
    <p className="muted small">Use ^ for powers and * for multiplication. Trigonometry uses {angle === "rad" ? "radians" : "degrees"}. Gaps mark undefined or unresolved intervals. Graph and table values are approximate.</p>
    <div className="quiz-graph-functions">
      {expressions.map((expression, i) => <label key={i}>Function {i + 1} · y =
        <input aria-label={`Function ${i + 1}`} placeholder={i === 0 ? "Example: x^2" : "Example: sin(x)"} value={expression} maxLength={MAX_EXPRESSION} autoComplete="off" autoCapitalize="off" spellCheck={false}
          aria-invalid={!!compiled[i].error} aria-describedby={compiled[i].error ? `${clipId}-error-${i}` : undefined}
          onChange={(event) => setExpressions((old) => old.map((value, index) => index === i ? event.target.value.slice(0, MAX_EXPRESSION) : value))} />
        {compiled[i].error && <span id={`${clipId}-error-${i}`} className="error">{compiled[i].error}</span>}
      </label>)}
    </div>
    <fieldset className="quiz-graph-viewport">
      <legend>Viewport</legend>
      {(Object.keys(bounds) as (keyof GraphViewport)[]).map((key) => {
        const label = `${key[0]} ${key.endsWith("Min") ? "minimum" : "maximum"}`;
        return <label key={key}>{label}<input aria-label={label} type="number" step="any" min={-1_000_000} max={1_000_000}
          value={bounds[key]} onChange={(event) => setBounds((old) => ({ ...old, [key]: event.target.value.slice(0, 24) }))} /></label>;
      })}
      <button type="button" onClick={() => setBounds(Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, String(value)])) as typeof bounds)}>Reset viewport</button>
    </fieldset>
    {!valid && <p role="alert">Enter increasing x and y limits between −1000000 and 1000000, at least 0.000001 apart.</p>}
    {!hasFunction && <p role="status">Enter a valid function of x to draw a graph and show numerical values.</p>}
    {valid && hasFunction && <>
      <ul className="quiz-graph-legend" aria-label="Function legend">{expressions.map((expression, i) => <li key={i}>
        <span className={`quiz-graph-swatch quiz-graph-line-${i}`} aria-hidden="true" />Function {i + 1}: {expression || "empty"} ({i === 0 ? "solid" : "dashed"})
      </li>)}</ul>
      <svg className="quiz-graph-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Function graph" aria-describedby={`${clipId}-description`}>
        <desc id={`${clipId}-description`}>Function 1 uses a solid line. Function 2 uses a dashed line. x ranges from {view.xMin} to {view.xMax}; y ranges from {view.yMin} to {view.yMax}. Undefined and unresolved intervals are left as gaps. Numerical values follow the graph.</desc>
        <defs><clipPath id={clipId}><rect x={padding} y={padding} width={width - padding * 2} height={height - padding * 2} /></clipPath></defs>
        <rect className="quiz-graph-frame" x={padding} y={padding} width={width - padding * 2} height={height - padding * 2} />
        {Array.from({ length: 5 }, (_, i) => {
          const x = view.xMin + (view.xMax - view.xMin) * i / 4;
          const y = view.yMin + (view.yMax - view.yMin) * i / 4;
          const tick = (n: number) => Math.abs(n) >= 10000 || (Math.abs(n) < 0.01 && n !== 0) ? n.toExponential(0) : Number(n.toPrecision(3)).toString();
          return <g key={i}>
            <line className="quiz-graph-grid" x1={px(x)} x2={px(x)} y1={padding} y2={height - padding} />
            <line className="quiz-graph-grid" x1={padding} x2={width - padding} y1={py(y)} y2={py(y)} />
            {i % 2 === 0 && <>
              <text textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} x={px(x)} y={height - padding + 32}>{tick(x)}</text>
              <text textAnchor="end" x={padding - 10} y={py(y) + 7}>{tick(y)}</text>
            </>}
          </g>;
        })}
        <g clipPath={`url(#${clipId})`}>
          {view.xMin <= 0 && view.xMax >= 0 && <line className="quiz-graph-axis" x1={px(0)} x2={px(0)} y1={padding} y2={height - padding} />}
          {view.yMin <= 0 && view.yMax >= 0 && <line className="quiz-graph-axis" x1={padding} x2={width - padding} y1={py(0)} y2={py(0)} />}
          {plots.map((plot, i) => <path key={i} data-function={i + 1} className={`quiz-graph-curve quiz-graph-line-${i}`} d={plot ? graphPath(plot.segments, px, py) : undefined} />)}
        </g>
        <text x={width - padding + 18} y={height - padding + 8}>x</text><text x={padding - 7} y={padding - 22}>y</text>
      </svg>
      {plots.map((plot, i) => {
        if (!compiled[i].evaluate || (plot?.segments.length && !plot.limited)) return null;
        return <p className="muted small" key={i} role="status">
          {plot?.segments.length ? `Function ${i + 1} reached the sampling limit.` : `Function ${i + 1} has no drawable values in this viewport.`}
        </p>;
      })}
      <details><summary>Numerical values</summary><div className="quiz-graph-table" role="region" aria-label="Graph value table" tabIndex={0}>
        <table><caption>Graph numerical values</caption><thead><tr><th scope="col">x</th><th scope="col">Function 1</th><th scope="col">Function 2</th></tr></thead>
          <tbody>{table.map((row, i) => <tr key={i}><th scope="row">{displayNumber(row.x)}</th>{row.values.map((value, j) => <td key={j}>{displayNumber(value)}</td>)}</tr>)}</tbody>
        </table>
      </div></details>
    </>}
  </section>;
}
