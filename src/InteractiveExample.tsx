import type { Note, Course } from "./model";
import { courseLink } from "./course-workspace";
import { id } from "./model";
import { Rich } from "./ui";
import { download } from "./storage";
const marker = /```lumen-example\n([^`]+)\n```/;
export function exampleStep(body: string): number | null {
  try {
    const match = marker.exec(body);
    if (!match) return null;
    const x = JSON.parse(match[1]);
    return x.kind === "secant-v1" &&
      Object.keys(x).every((k) => ["kind", "step"].includes(k)) &&
      typeof x.step === "number" &&
      Number.isFinite(x.step) &&
      x.step >= 0.25 &&
      x.step <= 3
      ? x.step
      : null;
  } catch {
    return null;
  }
}
export function secant(step: number) {
  if (!Number.isFinite(step) || step < 0.25 || step > 3)
    throw new Error("Choose a step from 0.25 to 3.");
  return {
    x: 1 + step,
    y: (1 + step) ** 2,
    rise: (1 + step) ** 2 - 1,
    slope: 2 + step,
  };
}
export function newExample(course?: Course): Note {
  const now = Date.now();
  return {
    id: id(),
    title: "Worked example · How a secant becomes a tangent",
    created: now,
    updated: now,
    authorship: "learner",
    reviewed: true,
    body: `${course ? courseLink(course) + "\n\n" : ""}Original Lumen mathematics example. Exploration is not a graded attempt.\n\n## Question\nFor f(x) = x², what is the average rate of change from x = 1 to x = 3?\n\n## Meaning and method\nA secant joins two points on the curve. Its slope is the rise (change in height) divided by the run (change in x). This gives the average change in f for each unit of x.\n\n## Worked steps\nAt x = 1, f(1) = 1² = 1. At x = 3, f(3) = 3² = 9. The rise is 9 − 1 = 8 and the run is 3 − 1 = 2, so the slope is 8 / 2 = 4.\n\n## Check\nStarting at height 1, moving 2 units with slope 4 increases the height by 2 × 4 = 8, reaching 9.\n\nNow explore: move the second point closer to x = 1. Writing its horizontal distance as h gives slope ((1+h)² − 1) / h = 2 + h. As h approaches zero, the slope approaches 2, the tangent slope at x = 1. The slider keeps h positive so it never divides by zero.\n\n\`\`\`lumen-example\n{"kind":"secant-v1","step":2}\n\`\`\``,
  };
}
export function InteractiveExample({
  note,
  change,
}: {
  note: Note;
  change: (n: Note) => void;
}) {
  const h = exampleStep(note.body);
  if (h === null) return null;
  const v = secant(h),
    n = (x: number) => Number(x.toFixed(4)).toString();
  const px = (x: number) => 40 + x * 80,
    py = (y: number) => 330 - y * 18;
  const path = Array.from({ length: 81 }, (_, i) => {
    const x = i / 20;
    return `${i ? "L" : "M"}${px(x)},${py(x * x)}`;
  }).join(" ");
  const set = (step: number) =>
    change({
      ...note,
      body: note.body.replace(
        marker,
        `\`\`\`lumen-example\n${JSON.stringify({ kind: "secant-v1", step })}\n\`\`\``,
      ),
      updated: Date.now(),
    });
  return (
    <section
      className="interactive-example panel"
      aria-label="Interactive secant example"
    >
      <span className="eyebrow">SEE THE RELATIONSHIP</span>
      <h2>{note.title}</h2>
      <Rich text={note.body.replace(marker, "")} />
      <div className="example-grid">
        <svg
          viewBox="0 0 400 370"
          role="img"
          aria-label={`Curve y equals x squared. Secant from (1, 1) to (${n(v.x)}, ${n(v.y)}), slope ${n(v.slope)}. Tangent slope at (1, 1) is 2.`}
        >
          <title>Secant and tangent on y = x²</title>
          <path d="M40 15 V330 H385" className="plot-axis" fill="none" />
          {[1, 2, 3, 4].map((x) => (
            <text key={x} x={px(x)} y="350" textAnchor="middle">
              {x}
            </text>
          ))}
          {[4, 8, 12, 16].map((y) => (
            <text key={y} x="32" y={py(y) + 4} textAnchor="end">
              {y}
            </text>
          ))}
          <path d={path} className="plot-curve" fill="none" />
          <path
            d={`M${px(0)},${py(1 - v.slope)} L${px(4)},${py(1 + 3 * v.slope)}`}
            className="plot-secant"
            fill="none"
          />
          <path
            d={`M${px(0)},${py(-1)} L${px(4)},${py(7)}`}
            className="plot-tangent"
            fill="none"
            strokeDasharray="6 5"
          />
          <circle cx={px(1)} cy={py(1)} r="5" fill="currentColor" />
          <circle cx={px(v.x)} cy={py(v.y)} r="6" className="plot-point" />
          <text x="375" y="366">
            x
          </text>
          <text x="14" y="20">
            y
          </text>
        </svg>
        <div>
          <p>
            Solid curve: x². Solid straight line: secant. Dashed line: tangent
            at (1, 1).
          </p>
          <label>
            Horizontal distance h: {n(h)}
            <input
              aria-label="Horizontal distance h"
              type="range"
              min="0.25"
              max="3"
              step="0.25"
              value={h}
              onChange={(e) => set(Number(e.target.value))}
            />
          </label>
          <table>
            <caption>Values for the selected second point</caption>
            <tbody>
              <tr>
                <th>First point</th>
                <td>(1, 1)</td>
              </tr>
              <tr>
                <th>Second point</th>
                <td>
                  ({n(v.x)}, {n(v.y)})
                </td>
              </tr>
              <tr>
                <th>Rise</th>
                <td>
                  {n(v.y)} − 1 = {n(v.rise)}
                </td>
              </tr>
              <tr>
                <th>Run</th>
                <td>
                  {n(v.x)} − 1 = {n(h)}
                </td>
              </tr>
              <tr>
                <th>Secant slope</th>
                <td>
                  {n(v.rise)} / {n(h)} = {n(v.slope)}
                </td>
              </tr>
              <tr>
                <th>Tangent slope</th>
                <td>2</td>
              </tr>
            </tbody>
          </table>
          <div className="row wrap">
            <button onClick={() => set(2)}>Reset example</button>
            <button
              onClick={() => download("lumen-secant-example.md", note.body)}
            >
              Export example as Markdown
            </button>
          </div>
          <p className="muted small">
            Your control position saves with this note and travels in complete
            backups. Exploring does not award a score or change a review
            schedule.
          </p>
        </div>
      </div>
    </section>
  );
}
