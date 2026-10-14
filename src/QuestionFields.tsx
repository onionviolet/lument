import { id } from "./model";
import type { ChoiceItem, ChoiceFormat } from "./assessment";
export type EditableQuestion = Pick<
  ChoiceItem,
  "prompt" | "format" | "options" | "key" | "rule" | "explanation" | "hints"
>;
export default function QuestionFields({
  q,
  edit,
}: {
  q: EditableQuestion;
  edit: (q: EditableQuestion) => void;
}) {
  if (
    !q ||
    !Array.isArray(q.options) ||
    !Array.isArray(q.key) ||
    !Array.isArray(q.hints) ||
    q.options.some(
      (o) =>
        !o ||
        typeof o.id !== "string" ||
        typeof o.text !== "string" ||
        typeof o.rationale !== "string",
    ) ||
    q.hints.some((h) => typeof h !== "string")
  )
    return (
      <p className="warning">
        Repair the draft JSON shape before using this editor.
      </p>
    );
  return (
    <div className="question-fields">
      <label>
        Question prompt
        <textarea
          aria-label="Question prompt"
          value={q.prompt}
          onChange={(e) => edit({ ...q, prompt: e.target.value })}
        />
      </label>
      <label>
        Question format
        <select
          aria-label="Question format"
          value={q.format}
          onChange={(e) =>
            edit({ ...q, format: e.target.value as ChoiceFormat, key: [] })
          }
        >
          <option value="single-choice">Single choice</option>
          <option value="multiple-response">Multiple response</option>
        </select>
      </label>
      <p className="muted small">
        Choose the deliberate key below. Multiple response requires the exact
        selected set, with no partial credit. Option IDs follow their text when
        reordered.
      </p>
      {q.options.map((o, i) => (
        <fieldset className="panel" key={o.id}>
          <legend>Option {i + 1}</legend>
          <label>
            Option text {i + 1}
            <input
              value={o.text}
              onChange={(e) =>
                edit({
                  ...q,
                  options: q.options.map((x) =>
                    x.id === o.id ? { ...x, text: e.target.value } : x,
                  ),
                })
              }
            />
          </label>
          <label className="check">
            <input
              type={q.format === "single-choice" ? "radio" : "checkbox"}
              name={"key-" + q.options[0]?.id}
              checked={q.key.includes(o.id)}
              onChange={(e) =>
                edit({
                  ...q,
                  key:
                    q.format === "single-choice"
                      ? [o.id]
                      : e.target.checked
                        ? [...q.key, o.id]
                        : q.key.filter((k) => k !== o.id),
                })
              }
            />
            Key option {i + 1}
          </label>
          <label>
            Option rationale {i + 1}
            <textarea
              aria-label={`Option rationale ${i + 1}`}
              value={o.rationale}
              onChange={(e) =>
                edit({
                  ...q,
                  options: q.options.map((x) =>
                    x.id === o.id ? { ...x, rationale: e.target.value } : x,
                  ),
                })
              }
            />
          </label>
          <div className="row wrap">
            <button
              disabled={i === 0}
              onClick={() => {
                const options = [...q.options];
                [options[i - 1], options[i]] = [options[i], options[i - 1]];
                edit({ ...q, options });
              }}
            >
              Move option {i + 1} up
            </button>
            <button
              disabled={q.options.length <= 2}
              onClick={() =>
                edit({
                  ...q,
                  options: q.options.filter((x) => x.id !== o.id),
                  key: q.key.filter((k) => k !== o.id),
                })
              }
            >
              Remove option {i + 1}
            </button>
          </div>
        </fieldset>
      ))}
      <button
        disabled={q.options.length >= 30}
        onClick={() =>
          edit({
            ...q,
            options: [...q.options, { id: id(), text: "", rationale: "" }],
          })
        }
      >
        Add option
      </button>
      <label>
        Explanation
        <textarea
          aria-label="Explanation"
          value={q.explanation}
          onChange={(e) => edit({ ...q, explanation: e.target.value })}
        />
      </label>
      <label>
        Hints (one per line)
        <textarea
          aria-label="Hints (one per line)"
          value={q.hints.join("\n")}
          onChange={(e) =>
            edit({
              ...q,
              hints: e.target.value ? e.target.value.split("\n") : [],
            })
          }
        />
      </label>
    </div>
  );
}
