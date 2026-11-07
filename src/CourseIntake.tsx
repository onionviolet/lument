import { useState } from "react";
import type { ContextItem, Course, Workspace } from "./model";
import { activeTest } from "./assessment";
import {
  applyCourseIntake,
  planCourseIntake,
  type IntakeObjective,
  type IntakePlan,
} from "./course-intake";
import { courseResources } from "./course-workspace";

type Target = "course" | "nremt-emt";
const key = (o: IntakeObjective) =>
  JSON.stringify([o.sourceId, o.revision, o.title, o.section]);
export function CourseIntake({
  w,
  course,
  change,
  generate,
}: {
  w: Workspace;
  course: Course;
  change: (w: Workspace) => void;
  generate: (
    sources: ContextItem[],
    request: string,
    format: string,
    target: Target,
  ) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [plan, setPlan] = useState<IntakePlan>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [target, setTarget] = useState<Target>("course");
  const [format, setFormat] = useState("single-choice");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const linked = new Set(courseResources(w, course).sources.map((s) => s.id));
  const sources = [...w.sources]
    .filter(
      (s) =>
        !s.missing &&
        s.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(linked.has(b.id)) - Number(linked.has(a.id)) ||
        a.title.localeCompare(b.title),
    );
  const act = (fn: () => void) => {
    try {
      setError("");
      setMessage("");
      fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const chosenObjectives =
    plan?.objectives.filter((o) => chosen.includes(key(o))) || [];
  const locked = !!activeTest(w);
  function preview() {
    const next = planCourseIntake(w, course, selected);
    setPlan(next);
    setChosen(next.objectives.map(key));
  }
  function prepareGeneration() {
    if (!plan || !chosenObjectives.length)
      throw new Error("Choose at least one extracted objective first.");
    if (chosenObjectives.length > 20)
      throw new Error("Select at most 20 objectives for one draft batch.");
    const requestedIds = [...new Set(chosenObjectives.map((o) => o.sourceId))];
    if (requestedIds.length > 3)
      throw new Error(
        "Select objectives from up to three sources for one draft batch; process the remaining sources in another batch.",
      );
    const contexts: ContextItem[] = requestedIds.map((id) => {
      const snapshot = plan.sources.find((s) => s.id === id)!;
      const source = w.sources.find((s) => s.id === id);
      const rev = source?.revisions.find((r) => r.id === snapshot.revision);
      if (
        !source ||
        source.missing ||
        source.current !== snapshot.revision ||
        !rev ||
        rev.text !== snapshot.text
      )
        throw new Error("A source changed. Refresh the objective preview.");
      const first = chosenObjectives.find((o) => o.sourceId === id)!;
      const position = rev.text.indexOf(first.title.slice(0, 50));
      const start = Math.max(0, position < 0 ? 0 : position - 1200);
      return {
        kind: "source",
        id: source.id,
        title: source.title,
        revision: rev.id,
        text: rev.text.slice(start, start + 6000),
      };
    });
    const objectives = chosenObjectives
      .map((o) => `- ${o.title} (source: ${o.sourceId})`)
      .join("\n");
    const request = `Create source-grounded practice for these selected course objectives:\n${objectives}\nUse only explicit support in the supplied passages. The syllabus does not establish exclusions, exact test mix or current local protocols. If a question or placement is ambiguous, leave it out. Preserve programming construction and written skills as separate activities when exact-output questions do not assess them. Physical skills need observed performance. Provide keys and explanations for every alternative.`;
    generate(contexts, request, format, target);
  }
  return (
    <section
      className="panel course-intake"
      aria-label="Organize course materials"
    >
      <h2>Turn course materials into practice</h2>
      <p>
        Select saved syllabi, outlines or course materials. Lumen extracts
        explicit objectives locally, then prepares a source-grounded question
        batch for review. Unknown scope stays unknown.
      </p>
      {locked && (
        <p>
          Submit the active test before changing course materials or generating
          questions.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <label>
        Find a saved source{" "}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <details>
        <summary>Choose sources ({selected.length} selected)</summary>
        {sources.map((s) => (
          <label className="check" key={s.id}>
            <input
              type="checkbox"
              checked={selected.includes(s.id)}
              onChange={(e) => {
                setSelected(
                  e.target.checked
                    ? [...selected, s.id]
                    : selected.filter((x) => x !== s.id),
                );
                setPlan(undefined);
                setChosen([]);
              }}
            />
            {s.title}
            {linked.has(s.id) ? " · already in course" : ""}
          </label>
        ))}
        {!sources.length && (
          <p>
            No saved sources match. Import material in Sources & notes first.
          </p>
        )}
      </details>
      <button
        disabled={!selected.length || locked}
        onClick={() => act(preview)}
      >
        Extract objective preview
      </button>
      {plan && (
        <>
          <p>
            {plan.objectives.length} explicit objectives found. Extraction can
            miss material or confuse formatting; inspect the source and keep
            unconfirmed content open.
          </p>
          {plan.warnings.map((warning) => (
            <p className="warning" key={warning}>
              {warning}
            </p>
          ))}
          {!!plan.objectives.length && (
            <div>
              <button onClick={() => setChosen(plan.objectives.map(key))}>
                Select all objectives
              </button>{" "}
              <button onClick={() => setChosen([])}>
                Clear objective selection
              </button>
            </div>
          )}
          {plan.sources.map((source) => {
            const items = plan.objectives.filter(
              (o) => o.sourceId === source.id,
            );
            if (!items.length) return null;
            return (
              <details key={source.id}>
                <summary>
                  {items[0].sourceTitle} · {items.length} objectives
                </summary>
                {items.map((o) => (
                  <label className="check" key={key(o)}>
                    <input
                      type="checkbox"
                      checked={chosen.includes(key(o))}
                      onChange={(e) =>
                        setChosen(
                          e.target.checked
                            ? [...chosen, key(o)]
                            : chosen.filter((x) => x !== key(o)),
                        )
                      }
                    />
                    {o.section}: {o.title}
                  </label>
                ))}
              </details>
            );
          })}
          <button
            disabled={!chosenObjectives.length || locked}
            onClick={() =>
              act(() => {
                const result = applyCourseIntake(
                  w,
                  course,
                  plan,
                  chosenObjectives,
                );
                change(result.workspace);
                const next = planCourseIntake(
                  result.workspace,
                  course,
                  selected,
                );
                setPlan(next);
                setChosen(
                  next.objectives
                    .filter((o) => chosen.includes(key(o)))
                    .map(key),
                );
                setMessage(
                  `${result.added} objectives added; existing objectives and history were preserved.`,
                );
              })
            }
          >
            Add selected objectives to course
          </button>
          <h3>Prepare a question batch</h3>
          <label>
            Assessment target{" "}
            <select
              aria-label="Intake assessment target"
              value={target}
              onChange={(e) => {
                const t = e.target.value as Target;
                setTarget(t);
                if (t === "nremt-emt") setFormat("category-sort");
              }}
            >
              <option value="course">
                Course practice / unconfirmed target
              </option>
              <option value="nremt-emt">NREMT EMT (verified target)</option>
            </select>
          </label>
          <label>
            Question format{" "}
            <select
              aria-label="Intake question format"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            >
              <option value="single-choice">Single choice</option>
              <option value="multiple-response">Multiple response</option>
              <option value="category-sort">Drag-and-drop categories</option>
              <option value="options-table">Options table</option>
              <option value="build-list">Build list</option>
              <option value="exact-text" disabled={target === "nremt-emt"}>
                Exact output / text
              </option>
            </select>
          </label>
          <p className="muted small">
            One batch uses selected objectives from up to three sources and a
            short excerpt from each. Inspect and adjust passages, format and
            count in Learning studio before sending. Automated checks cannot
            certify an answer; every question stays a draft until source review.
          </p>
          <button
            disabled={!chosenObjectives.length || locked}
            onClick={() => act(prepareGeneration)}
          >
            Prepare source-grounded draft batch
          </button>
        </>
      )}
    </section>
  );
}
