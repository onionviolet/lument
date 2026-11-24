// Key editors for the formats whose shape is not a plain option list.
// Each one edits options, rows and key together so they never drift apart.
import type { ReactNode } from "react";
import { id } from "./model";
import type { ChoiceFormat } from "./assessment";
import type { EditableQuestion } from "./QuestionFields";
import { HotspotImage } from "./Hotspot";
import { hotspotRegion, imagePercent, matrixSize, MAX_MATRIX_SIDE, MAX_PLOT_POINTS } from "./formats";
import MatrixFields from "./MatrixFields";
import PlotPoints from "./PlotPoints";

type Props = { q: EditableQuestion; edit: (q: EditableQuestion) => void };
type Part = { id: string; text: string; rationale: string };
const fresh = (): Part => ({ id: id(), text: "", rationale: "" });
const setText = (xs: Part[], pid: string, text: string) =>
  xs.map((x) => (x.id === pid ? { ...x, text } : x));
const setWhy = (xs: Part[], pid: string, rationale: string) =>
  xs.map((x) => (x.id === pid ? { ...x, rationale } : x));

function Field({
  label,
  value,
  set,
  area,
  mode,
}: {
  label: string;
  value: string;
  set: (v: string) => void;
  area?: boolean;
  mode?: "decimal" | "numeric";
}) {
  return (
    <label>
      {label}
      {area ? (
        <textarea aria-label={label} value={value} onChange={(e) => set(e.target.value)} />
      ) : (
        <input
          aria-label={label}
          inputMode={mode}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </label>
  );
}

function Cloze({ q, edit }: Props) {
  const rows = q.rows || [];
  const owned = (rowId: string) =>
    q.key
      .filter((k) => k.startsWith(rowId + "="))
      .map((k) => q.options.find((o) => o.id === k.slice(rowId.length + 1)))
      .filter((o): o is Part => !!o);
  return (
    <>
      {rows.map((r, ri) => (
        <fieldset className="panel" key={r.id}>
          <legend>Blank {ri + 1}</legend>
          <Field
            label={`Blank text ${ri + 1}`}
            value={r.text}
            set={(v) => edit({ ...q, rows: setText(rows, r.id, v) })}
          />
          {owned(r.id).map((o, oi) => (
            <div className="row wrap" key={o.id}>
              <Field
                label={`Accepted answer ${oi + 1} for blank ${ri + 1}`}
                value={o.text}
                set={(v) => edit({ ...q, options: setText(q.options, o.id, v) })}
              />
              <button
                disabled={owned(r.id).length <= 1}
                onClick={() =>
                  edit({
                    ...q,
                    options: q.options.filter((x) => x.id !== o.id),
                    key: q.key.filter((k) => k !== r.id + "=" + o.id),
                  })
                }
              >
                Remove accepted answer {oi + 1} for blank {ri + 1}
              </button>
            </div>
          ))}
          <Field
            label={`Blank rationale ${ri + 1}`}
            value={r.rationale}
            area
            set={(v) => edit({ ...q, rows: setWhy(rows, r.id, v) })}
          />
          <div className="row wrap">
            <button
              disabled={q.options.length >= 30}
              onClick={() => {
                const o = fresh();
                edit({ ...q, options: [...q.options, o], key: [...q.key, r.id + "=" + o.id] });
              }}
            >
              Add accepted answer for blank {ri + 1}
            </button>
            <button
              disabled={rows.length <= 1}
              onClick={() => {
                const gone = owned(r.id).map((o) => o.id);
                edit({
                  ...q,
                  rows: rows.filter((x) => x.id !== r.id),
                  options: q.options.filter((o) => !gone.includes(o.id)),
                  key: q.key.filter((k) => !k.startsWith(r.id + "=")),
                });
              }}
            >
              Remove blank {ri + 1}
            </button>
          </div>
        </fieldset>
      ))}
      <button
        disabled={rows.length >= 8}
        onClick={() => {
          const [r, o] = [fresh(), fresh()];
          edit({
            ...q,
            rows: [...rows, r],
            options: [...q.options, o],
            key: [...q.key, r.id + "=" + o.id],
          });
        }}
      >
        Add blank
      </button>
    </>
  );
}

function Tiered({ q, edit }: Props) {
  const step = (oid: string) =>
    q.key.find((k) => k.startsWith(oid + "="))?.slice(oid.length + 1) ?? "";
  const setStep = (oid: string, n: string) =>
    edit({ ...q, key: [...q.key.filter((k) => !k.startsWith(oid + "=")), oid + "=" + n] });
  return (
    <>
      {q.options.map((o, i) => (
        <fieldset className="panel" key={o.id}>
          <legend>Step {i + 1}</legend>
          <Field
            label={`Step text ${i + 1}`}
            value={o.text}
            set={(v) => edit({ ...q, options: setText(q.options, o.id, v) })}
          />
          <label>
            Step number {i + 1}
            <input
              type="number"
              min="1"
              aria-label={`Step number ${i + 1}`}
              value={step(o.id)}
              onChange={(e) => setStep(o.id, e.target.value)}
            />
          </label>
          <Field
            label={`Step rationale ${i + 1}`}
            value={o.rationale}
            area
            set={(v) => edit({ ...q, options: setWhy(q.options, o.id, v) })}
          />
          <button
            disabled={q.options.length <= 2}
            onClick={() =>
              edit({
                ...q,
                options: q.options.filter((x) => x.id !== o.id),
                key: q.key.filter((k) => !k.startsWith(o.id + "=")),
              })
            }
          >
            Remove step {i + 1}
          </button>
        </fieldset>
      ))}
      <button
        disabled={q.options.length >= 30}
        onClick={() => {
          const o = fresh();
          edit({
            ...q,
            options: [...q.options, o],
            key: [...q.key, `${o.id}=${q.options.length + 1}`],
          });
        }}
      >
        Add step
      </button>
    </>
  );
}

function AnswerReason({ q, edit }: Props) {
  const rows = q.rows || [];
  const [answer = "", reason = ""] = q.key;
  const group = "key-" + (q.options[0]?.id ?? "");
  return (
    <>
      {q.options.map((o, i) => (
        <fieldset className="panel" key={o.id}>
          <legend>Answer {i + 1}</legend>
          <Field
            label={`Answer text ${i + 1}`}
            value={o.text}
            set={(v) => edit({ ...q, options: setText(q.options, o.id, v) })}
          />
          <label className="check">
            <input
              type="radio"
              name={group + "-answer"}
              checked={answer === o.id}
              onChange={() => edit({ ...q, key: [o.id, reason] })}
            />
            Correct answer {i + 1}
          </label>
          <Field
            label={`Answer rationale ${i + 1}`}
            value={o.rationale}
            area
            set={(v) => edit({ ...q, options: setWhy(q.options, o.id, v) })}
          />
          <button
            disabled={q.options.length <= 2}
            onClick={() =>
              edit({
                ...q,
                options: q.options.filter((x) => x.id !== o.id),
                key: [answer === o.id ? "" : answer, reason],
              })
            }
          >
            Remove answer {i + 1}
          </button>
        </fieldset>
      ))}
      <button
        disabled={q.options.length >= 8}
        onClick={() => edit({ ...q, options: [...q.options, fresh()] })}
      >
        Add answer
      </button>
      {rows.map((r, i) => (
        <fieldset className="panel" key={r.id}>
          <legend>Reason {i + 1}</legend>
          <Field
            label={`Reason text ${i + 1}`}
            value={r.text}
            set={(v) => edit({ ...q, rows: setText(rows, r.id, v) })}
          />
          <label className="check">
            <input
              type="radio"
              name={group + "-reason"}
              checked={reason === "why=" + r.id}
              onChange={() => edit({ ...q, key: [answer, "why=" + r.id] })}
            />
            Correct reason {i + 1}
          </label>
          <Field
            label={`Reason rationale ${i + 1}`}
            value={r.rationale}
            area
            set={(v) => edit({ ...q, rows: setWhy(rows, r.id, v) })}
          />
          <button
            disabled={rows.length <= 2}
            onClick={() =>
              edit({
                ...q,
                rows: rows.filter((x) => x.id !== r.id),
                key: [answer, reason === "why=" + r.id ? "" : reason],
              })
            }
          >
            Remove reason {i + 1}
          </button>
        </fieldset>
      ))}
      <button
        disabled={rows.length >= 6}
        onClick={() => edit({ ...q, rows: [...rows, fresh()] })}
      >
        Add reason
      </button>
    </>
  );
}

function ShortAnswer({ q, edit }: Props) {
  const put = (options: Part[]) => edit({ ...q, options, key: options.map((o) => o.id) });
  return (
    <>
      {q.options.map((o, i) => (
        <div className="row wrap" key={o.id}>
          <Field
            label={`Rubric point ${i + 1}`}
            value={o.text}
            set={(v) => put(setText(q.options, o.id, v))}
          />
          <button
            disabled={q.options.length <= 1}
            onClick={() => put(q.options.filter((x) => x.id !== o.id))}
          >
            Remove rubric point {i + 1}
          </button>
        </div>
      ))}
      <button disabled={q.options.length >= 8} onClick={() => put([...q.options, fresh()])}>
        Add rubric point
      </button>
    </>
  );
}

function NumberLine({ q, edit }: Props) {
  const key = [0, 1, 2, 3, 4].map((i) => q.key[i] ?? "");
  const at = (i: number) => (v: string) =>
    edit({ ...q, key: key.map((x, j) => (j === i ? v : x)) });
  return (
    <div className="row wrap">
      <Field label="Correct value" mode="decimal" value={key[0]} set={at(0)} />
      <Field label="Tolerance" mode="decimal" value={key[1]} set={at(1)} />
      <Field label="Low end" mode="decimal" value={key[2]} set={at(2)} />
      <Field label="High end" mode="decimal" value={key[3]} set={at(3)} />
      <Field label="Marker step" mode="decimal" value={key[4]} set={at(4)} />
      <Field
        label="Unit"
        value={q.options[0]?.text ?? ""}
        set={(v) => edit({ ...q, options: [{ ...(q.options[0] ?? fresh()), text: v }] })}
      />
    </div>
  );
}

function Hotspot({ q, edit }: Props) {
  const firstCorner = q.key.slice(0, 2);
  const [left, top] = firstCorner.map(imagePercent);
  const region = hotspotRegion(q.key);
  return (
    <fieldset className="panel">
      <legend>Correct region</legend>
      {q.image && <>
        <p>{left === undefined || top === undefined || region
          ? "Select the first corner on the image."
          : "Select the opposite corner."}</p>
        <HotspotImage image={q.image} point={firstCorner} region={region} place={(point) => {
          if (left === undefined || top === undefined || region) {
            edit({ ...q, key: [...point, "", ""] });
            return;
          }
          const [x, y] = point.map(Number);
          edit({ ...q, key: [
            Math.min(left, x), Math.min(top, y), Math.max(left, x), Math.max(top, y),
          ].map(String) });
        }} />
      </>}
      <div className="row wrap">
        {["Left", "Top", "Right", "Bottom"].map((edge, index) => (
          <Field key={edge} label={`${edge} edge (%)`} value={q.key[index] ?? ""} mode="decimal"
            set={(value) => edit({ ...q, key: q.key.map((entry, i) => i === index ? value : entry) })} />
        ))}
      </div>
      <Field label="Correct region description" value={q.options[0]?.text ?? ""}
        set={(value) => edit({ ...q, options: [{ ...q.options[0], text: value }] })} />
    </fieldset>
  );
}

function Matrix({ q, edit }: Props) {
  const { rows, columns } = matrixSize(q.key) ?? { rows: 2, columns: 2 };
  const cells = q.key.slice(2);
  const resize = (nextRows: number, nextColumns: number) => {
    const values = Array.from({ length: nextRows * nextColumns }, (_, index) => {
      const row = Math.floor(index / nextColumns), column = index % nextColumns;
      return row < rows && column < columns ? cells[row * columns + column] ?? "" : "";
    });
    edit({ ...q, key: [String(nextRows), String(nextColumns), ...values] });
  };
  const dimensions = Array.from({ length: MAX_MATRIX_SIDE }, (_, index) => index + 1);
  return (
    <fieldset className="panel">
      <legend>Correct matrix</legend>
      <div className="row wrap">
        <label>Rows
          <select value={rows} onChange={(e) => resize(Number(e.target.value), columns)}>
            {dimensions.map((count) => <option key={count}>{count}</option>)}
          </select>
        </label>
        <label>Columns
          <select value={columns} onChange={(e) => resize(rows, Number(e.target.value))}>
            {dimensions.map((count) => <option key={count}>{count}</option>)}
          </select>
        </label>
      </div>
      <MatrixFields rows={rows} columns={columns} values={cells}
        change={(values) => edit({ ...q, key: [String(rows), String(columns), ...values] })} />
    </fieldset>
  );
}

const EDITORS: Partial<Record<ChoiceFormat, (p: Props) => ReactNode>> = {
  cloze: Cloze,
  "tiered-order": Tiered,
  "answer-reason": AnswerReason,
  "short-answer": ShortAnswer,
  "number-line": NumberLine,
  hotspot: Hotspot,
  matrix: Matrix,
  "plot-points": ({ q, edit }) => {
    const count = Math.max(1, Math.min(MAX_PLOT_POINTS, Math.ceil(q.key.length / 2)));
    return (
      <fieldset className="panel">
        <legend>Correct points</legend>
        <label>Number of points
          <select value={count} onChange={(e) => edit({
            ...q, key: Array.from({ length: 2 * Number(e.target.value) }, (_, index) => q.key[index] ?? ""),
          })}>
            {Array.from({ length: MAX_PLOT_POINTS }, (_, index) =>
              <option key={index}>{index + 1}</option>)}
          </select>
        </label>
        <PlotPoints count={count} values={q.key} label="Correct points"
          change={(key) => edit({ ...q, key: key.length ? key : Array(count * 2).fill("") })} />
      </fieldset>
    );
  },
  polynomial: ({ q, edit }) => (
    <Field label="Correct polynomial in x" value={q.options[0]?.text ?? ""}
      set={(text) => {
        const option = { ...(q.options[0] ?? fresh()), text };
        edit({ ...q, options: [option], key: [option.id] });
      }} />
  ),
};
export default function CustomEditor(p: Props) {
  const Editor = EDITORS[p.q.format];
  return Editor ? <Editor {...p} /> : null;
}
