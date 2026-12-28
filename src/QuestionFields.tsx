import AuthorChoiceFeedback from "./AuthorChoiceFeedback";
import { useState } from "react";
import { id } from "./model";
import {
  CHOICE_FORMATS,
  isSequence,
  isClassification,
  isTyped,
  ruleFor,
  type ChoiceItem,
  type ChoiceFormat,
  type ItemCase,
  type ItemImage,
} from "./assessment";
import { FORMATS, UNIT_CONVERSION, compatibleUnits } from "./formats";
import CustomEditor from "./FormatEditors";
import { storeMedia } from "./db";
import { MediaImage } from "./ui";
import { Folded } from "./Folded";
export type EditableQuestion = Pick<
  ChoiceItem,
  "prompt" | "format" | "options" | "key" | "rule" | "explanation" | "hints"
> & { rows?: ChoiceItem["rows"]; case?: ItemCase; image?: ItemImage; calculator?: ChoiceItem["calculator"] };
export default function QuestionFields({
  q,
  edit,
  storePicture,
  cases = [],
  calculatorPermissionEditable = true,
  pictures = true,
}: {
  q: EditableQuestion;
  edit: (q: EditableQuestion) => void;
  /** Stores a picture for this question and puts it there once stored, even if this editor has closed by then. */
  storePicture?: (store: () => Promise<string>) => Promise<unknown>;
  cases?: ItemCase[];
  calculatorPermissionEditable?: boolean;
  /** An AI draft takes pictures only once it is accepted. One it already has can still be described or removed. */
  pictures?: boolean;
}) {
  const [imageError, setImageError] = useState("");
  const spec = q && FORMATS[q.format];
  const nouns = spec?.nouns;
  if (
    !q ||
    !spec ||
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
  const picture = (
      <fieldset className="panel question-image">
        <legend>{q.format === "hotspot" ? "Image (required)" : "Image (optional)"}</legend>
        {!pictures ? <p className="muted small">Add an image in the saved collection editor after accepting this draft.</p> : <label>
          {q.image ? "Replace image" : "Add image"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            aria-label="Question image file"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                if (
                  ![
                    "image/png",
                    "image/jpeg",
                    "image/gif",
                    "image/webp",
                  ].includes(f.type)
                )
                  throw new Error("Use PNG, JPEG, GIF or WebP.");
                if (f.size > 10 * 1024 * 1024)
                  throw new Error("Use an image under 10 MB.");
                setImageError("");
                if (storePicture) await storePicture(() => storeMedia(f));
                else edit({
                  ...q,
                  image: { src: await storeMedia(f), alt: q.image?.alt ?? "" },
                });
              } catch (err) {
                setImageError((err as Error).message);
              }
            }}
          />
        </label>}
        {imageError && (
          <p role="alert" className="error">
            {imageError}
          </p>
        )}
        {q.image && (
          <>
            {q.format !== "hotspot" && <MediaImage
              className="quiz-image"
              value={q.image.src}
              alt={q.image.alt || "Question image (no alt text yet)"}
            />}
            <label>
              Image alt text (required)
              <input
                aria-label="Image alt text"
                value={q.image.alt}
                onChange={(e) =>
                  edit({
                    ...q,
                    image: { src: q.image!.src, alt: e.target.value },
                  })
                }
              />
            </label>
            <button onClick={() => edit({ ...q, image: undefined })}>
              Remove image
            </button>
          </>
        )}
      </fieldset>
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
          onChange={(e) => {
            const format = e.target.value as ChoiceFormat;
            // Formats with their own shape start clean; the prompt and the rest stay.
            if (FORMATS[format].editor === "custom" || spec.editor === "custom") {
              const two = [0, 1].map(() => ({ id: id(), text: "", rationale: "" }));
              const start = FORMATS[format].blank({
                ...(q as ChoiceItem),
                format,
                rule: ruleFor(format),
                options: two,
                key: [],
                rows: undefined,
              });
              return edit({
                ...q,
                format,
                rule: start.rule,
                options: start.options,
                key: start.key,
                rows: start.rows,
              });
            }
            const options = isTyped(format)
              ? [{ id: id(), text: "", rationale: "" }]
              : isTyped(q.format)
                ? [
                    { id: id(), text: "", rationale: "" },
                    { id: id(), text: "", rationale: "" },
                  ]
                : q.options;
            edit({
              ...q,
              format,
              rule: ruleFor(format),
              options,
              key: FORMATS[format].emptyKey(options),
              rows:
                isClassification(format)
                  ? q.rows || [
                      { id: id(), text: "", rationale: "" },
                      { id: id(), text: "", rationale: "" },
                    ]
                  : undefined,
            });
          }}
        >
          {CHOICE_FORMATS.map((f) => (
            <option key={f} value={f}>
              {FORMATS[f].label}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">
        {spec.editorHint}
      </p>
      {q.format === "hotspot" && picture}
      {spec.editor === "table" && nouns &&
        q.rows?.map((r, ri) => (
          <fieldset className="panel" key={r.id}>
            <legend>{nouns.row} {ri + 1}</legend>
            <label>
              {nouns.rowText} {ri + 1}
              <input
                value={r.text}
                onChange={(e) =>
                  edit({
                    ...q,
                    rows: q.rows!.map((x) =>
                      x.id === r.id ? { ...x, text: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <label>
              {nouns.rowKey} {ri + 1}
              <select
                aria-label={`${nouns.rowKey} ${ri + 1}`}
                value={
                  q.key.find((k) => k.startsWith(r.id + "="))?.split("=")[1] ||
                  ""
                }
                onChange={(e) =>
                  edit({
                    ...q,
                    key: [
                      ...q.key.filter((k) => !k.startsWith(r.id + "=")),
                      ...(e.target.value ? [r.id + "=" + e.target.value] : []),
                    ],
                  })
                }
              >
                <option value="">Not chosen</option>
                {q.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.text || "(blank column)"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {nouns.rowWhy} {ri + 1}
              <textarea
                aria-label={`${nouns.rowWhy} ${ri + 1}`}
                value={r.rationale}
                onChange={(e) =>
                  edit({
                    ...q,
                    rows: q.rows!.map((x) =>
                      x.id === r.id ? { ...x, rationale: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <button
              disabled={q.rows!.length <= 2}
              onClick={() =>
                edit({
                  ...q,
                  rows: q.rows!.filter((x) => x.id !== r.id),
                  key: q.key.filter((k) => !k.startsWith(r.id + "=")),
                })
              }
            >
              Remove row {ri + 1}
            </button>
          </fieldset>
        ))}
      {spec.editor === "table" && (
        <button
          disabled={(q.rows?.length || 0) >= 12}
          onClick={() =>
            edit({
              ...q,
              rows: [...(q.rows || []), { id: id(), text: "", rationale: "" }],
            })
          }
        >
          {nouns?.addRow}
        </button>
      )}
      {spec.editor === "custom" && <CustomEditor q={q} edit={edit} />}
      {spec.editor === "numeric" && (
        <div className="quiz-numeric-fields">
          <p className="muted small">
            Enter the correct value and its tolerance in the stated unit.
          </p>
          <div className="row wrap">
            <label>
              Correct value
              <input
                aria-label="Correct value"
                inputMode="decimal"
                value={q.key[0] ?? ""}
                onChange={(e) =>
                  edit({ ...q, key: [e.target.value, q.key[1] ?? "0", ...q.key.slice(2)] })
                }
              />
            </label>
            <label>
              Tolerance (plus or minus)
              <input
                aria-label="Tolerance"
                inputMode="decimal"
                value={q.key[1] ?? "0"}
                onChange={(e) =>
                  edit({ ...q, key: [q.key[0] ?? "", e.target.value, ...q.key.slice(2)] })
                }
              />
            </label>
            <label>
              Unit
              <input
                aria-label="Unit"
                value={q.options[0]?.text ?? ""}
                onChange={(e) =>
                  edit({
                    ...q,
                    options: [{ ...q.options[0], text: e.target.value }],
                  })
                }
              />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={q.key[2] === UNIT_CONVERSION}
              disabled={q.key[2] !== UNIT_CONVERSION && !compatibleUnits(q.options[0]?.text ?? "").length}
              onChange={(e) => edit({
                ...q,
                key: [q.key[0] ?? "", q.key[1] ?? "0", ...(e.target.checked ? [UNIT_CONVERSION] : [])],
              })} />
            Accept equivalent units
          </label>
          {q.key[2] === UNIT_CONVERSION && <p className="muted small">
            {compatibleUnits(q.options[0]?.text ?? "").join(", ") || "Enter a supported unit to enable conversion."}
          </p>}
        </div>
      )}
      {spec.editor === "accepted" ? (
        <div>
          <p className="muted small">
            {spec.acceptedHint}
          </p>
          {q.options.map((o, i) => (
            <div className="row wrap" key={o.id}>
              <label>
                Accepted answer {i + 1}
                <textarea
                  aria-label={`Accepted answer ${i + 1}`}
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
              <button
                disabled={q.options.length <= 1}
                onClick={() => {
                  const options = q.options.filter((x) => x.id !== o.id);
                  edit({ ...q, options, key: options.map((x) => x.id) });
                }}
              >
                Remove accepted answer {i + 1}
              </button>
            </div>
          ))}
          <button
            disabled={q.options.length >= 30}
            onClick={() => {
              const options = [
                ...q.options,
                { id: id(), text: "", rationale: "" },
              ];
              edit({ ...q, options, key: options.map((x) => x.id) });
            }}
          >
            Add accepted answer
          </button>
        </div>
      ) : null}
      {!isTyped(q.format) && spec.editor !== "custom" &&
        q.options.map((o, i) => (
          <fieldset className="panel" key={o.id}>
            <legend>Option {i + 1}</legend>
            <label>
              {nouns?.option ?? "Option text"}{" "}
              {i + 1}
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
            {isClassification(q.format) ? null : isSequence(q.format) ? (
              <label>
                Position in the key {i + 1}
                <input
                  type="number"
                  min="1"
                  max={q.options.length}
                  aria-label={`Position in the key ${i + 1}`}
                  value={
                    q.key.indexOf(o.id) >= 0 ? q.key.indexOf(o.id) + 1 : ""
                  }
                  onChange={(e) => {
                    const rest = q.key.filter((k) => k !== o.id);
                    const pos = e.target.value ? Number(e.target.value) : 0;
                    if (!pos) return edit({ ...q, key: rest });
                    rest.splice(Math.min(pos - 1, rest.length), 0, o.id);
                    edit({ ...q, key: rest });
                  }}
                />
              </label>
            ) : (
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
                Option {i + 1} is correct
              </label>
            )}
            <label>
              {q.format !== "single-choice" && q.format !== "multiple-response" ? `Option rationale ${i + 1}` : <span className="muted small">{q.key.includes(o.id) ? "Explain why the cited passage supports this option." : "Explain why this option does not fit the cited passage."}</span>}
              <textarea
                rows={2}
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
                className="quiet"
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
                className="quiet"
                disabled={q.options.length <= 2}
                onClick={() =>
                  edit({
                    ...q,
                    options: q.options.filter((x) => x.id !== o.id),
                    key: q.key.filter(
                      (k) => k !== o.id && !k.endsWith("=" + o.id),
                    ),
                  })
                }
              >
                Remove option {i + 1}
              </button>
            </div>
          </fieldset>
        ))}
      {!isTyped(q.format) && spec.editor !== "custom" && (
        <button
          disabled={q.options.length >= spec.maxOptions}
          onClick={() =>
            edit({
              ...q,
              options: [...q.options, { id: id(), text: "", rationale: "" }],
            })
          }
        >
          Add option
        </button>
      )}
      <label>
        {q.format === "short-answer" ? "Model answer (explanation)" : "Explanation"}
        <textarea
          aria-label="Explanation"
          value={q.explanation}
          onChange={(e) => edit({ ...q, explanation: e.target.value })}
        />
      </label>
      <Folded className="question-extras" summary="Hints, picture, calculator, shared case" start={!!(q.hints.length || q.image || q.calculator || q.case)}>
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
        {q.format !== "hotspot" && picture}
        {calculatorPermissionEditable ? <>
          <label>
            Calculator allowed
            <select
              aria-label="Calculator allowed"
              value={q.calculator ?? ""}
              onChange={(e) => edit({ ...q, calculator: (e.target.value || undefined) as ChoiceItem["calculator"] })}
            >
              <option value="">None</option>
              <option value="basic">Basic</option>
              <option value="scientific">Scientific</option>
              <option value="graphing">Graphing</option>
            </select>
          </label>
          <p className="muted small">Enables the calculator during practice and tests for this question.</p>
        </> : <p className="muted small">Enable calculator permission in the saved collection editor after accepting this draft.</p>}
        <fieldset className="panel question-case">
          <legend>Shared case (optional)</legend>
          <p className="muted small">
            Questions with the same case name show the same text above their own
            question and run next to each other.
          </p>
          <label>
            Case name
            <input
              list={"case-names-" + q.options[0]?.id}
              aria-label="Case name"
              value={q.case?.id ?? ""}
              onChange={(e) => {
                const name = e.target.value;
                const known = cases.find((c) => c.id === name);
                const text = q.case?.text || known?.text || "";
                edit({
                  ...q,
                  case: name || text ? { id: name, text } : undefined,
                });
              }}
            />
            <datalist id={"case-names-" + q.options[0]?.id}>
              {[...new Set(cases.map((c) => c.id))].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          {q.case && (
            <>
              <label>
                Case text
                <textarea
                  aria-label="Case text"
                  value={q.case.text}
                  onChange={(e) =>
                    edit({
                      ...q,
                      case:
                        q.case!.id || e.target.value
                          ? { id: q.case!.id, text: e.target.value }
                          : undefined,
                    })
                  }
                />
              </label>
              <button onClick={() => edit({ ...q, case: undefined })}>
                Remove case
              </button>
            </>
          )}
        </fieldset>
      </Folded>
      <AuthorChoiceFeedback q={q} />
    </div>
  );
}
