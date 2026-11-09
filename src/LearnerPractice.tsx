import { useState } from "react";
import type { Workspace } from "./model";
import { CHOICE_FORMATS, type ChoiceFormat } from "./assessment";
import { FORMAT_LABEL, type Built } from "./emt";
import { progressRows } from "./progress-report";
import {
  buildLearnerPractice,
  matchingPractice,
  type PracticeSelection,
} from "./quiz-practice";
export default function LearnerPractice({
  w,
  blocked,
  launch,
}: {
  w: Workspace;
  blocked: boolean;
  launch: (
    title: string,
    built: Built,
    mode: "practice" | "test",
    minutes: number,
  ) => void;
}) {
  const [selection, setSelection] = useState<PracticeSelection>({
    history: "any",
  });
  const [count, setCount] = useState(10);
  const [mode, setMode] = useState<"practice" | "test">("practice");
  const [minutes, setMinutes] = useState(0);
  const rows = progressRows(w, "collection").sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true }),
  );
  const validCount = Number.isInteger(count) && count >= 1 && count <= 100;
  const matches = matchingPractice(w, selection);
  const update = (patch: Partial<PracticeSelection>) =>
    setSelection((old) => ({ ...old, ...patch }));
  return (
    <section className="panel" aria-label="Build a practice session">
      <h2>Choose questions and start</h2>
      <p>
        Practice any subject here. Explanations follow each checked answer in
        practice; tests keep them until submission.
      </p>
      <div className="quiz-form">
        <label>
          Topic or collection
          <select
            aria-label="Practice collection"
            value={selection.collectionId || ""}
            onChange={(e) =>
              update({ collectionId: e.target.value || undefined })
            }
          >
            <option value="">All reviewed material</option>
            {rows.map((row) => (
              <option key={row.key} value={row.key}>
                {row.label} · {row.seenItems}/{row.items} tried
                {row.attempts
                  ? ` · ${row.correct}/${row.attempts} correct`
                  : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Find questions
          <input
            type="search"
            value={selection.query || ""}
            placeholder="Search questions, topics or sources"
            onChange={(e) => update({ query: e.target.value })}
          />
        </label>
        <label>
          Question format
          <select
            value={selection.format || ""}
            onChange={(e) =>
              update({
                format: (e.target.value || undefined) as
                  ChoiceFormat | undefined,
              })
            }
          >
            <option value="">All formats</option>
            {CHOICE_FORMATS.map((format) => (
              <option key={format} value={format}>
                {FORMAT_LABEL[format]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Practice history
          <select
            value={selection.history}
            onChange={(e) =>
              update({
                history: e.target.value as PracticeSelection["history"],
              })
            }
          >
            <option value="any">All questions</option>
            <option value="new">Not tried yet</option>
            <option value="seen">Tried before</option>
          </select>
        </label>
        <label>
          Questions in session
          <input
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </label>
        <label>
          Feedback
          <select
            aria-label="Session feedback"
            value={mode}
            onChange={(e) => setMode(e.target.value as "practice" | "test")}
          >
            <option value="practice">After each answer (practice)</option>
            <option value="test">After submission (test)</option>
          </select>
        </label>
        {mode === "test" && (
          <label>
            Time limit (minutes, 0 for untimed)
            <input
              type="number"
              min={0}
              max={180}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
            />
          </label>
        )}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={!!selection.starred}
          onChange={(e) => update({ starred: e.target.checked })}
        />
        Starred questions only
      </label>
      <p role="status">
        {matches.length} matching reviewed question
        {matches.length === 1 ? "" : "s"}
        {matches.length
          ? ` · ${Math.min(Number.isFinite(count) ? Math.max(1, Math.min(100, Math.round(count))) : 10, matches.length)} in this session`
          : ". Try clearing a filter or review questions from your material."}
        .
      </p>
      {!validCount && (
        <p role="alert">Choose a whole number from 1 to 100 questions.</p>
      )}
      {blocked && <p>Finish the open test before starting another session.</p>}
      <button
        className="primary"
        disabled={
          !validCount ||
          blocked ||
          !matches.length ||
          !Number.isFinite(minutes) ||
          minutes < 0 ||
          minutes > 180
        }
        onClick={() => {
          const title =
            w.questionCollections?.find((c) => c.id === selection.collectionId)
              ?.title || "Mixed topic practice";
          launch(
            title,
            buildLearnerPractice(w, selection, count),
            mode,
            mode === "test" ? minutes : 0,
          );
        }}
      >
        {mode === "practice" ? "Start practice" : "Start test"}
      </button>
    </section>
  );
}
