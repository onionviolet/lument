import type { Activity } from "./model";

// These contracts describe executable objects in Courses, not suggested future tools.
export const primitives = [
  {
    kind: "number",
    title: "Numeric production",
    input: "numeric text",
    grading: "finite numeric comparison with explicit tolerance",
    aiFeedback: true,
    accessibility: "labeled text response and Markdown working",
    persisted: "response, working note, immutable evidence and review schedule",
    sourceLink: true,
    mobile: true,
    export: "Lumen JSON and Markdown working notes",
    runtime: [],
  },
  {
    kind: "code",
    title: "Code-output prediction",
    input: "exact text",
    grading: "exact output; no code execution",
    aiFeedback: true,
    accessibility: "text code listing and response",
    persisted: "response, trace note, immutable evidence and review schedule",
    sourceLink: true,
    mobile: true,
    export: "Lumen JSON and Markdown trace notes",
    runtime: [],
  },
  {
    kind: "argument",
    title: "Source comparison / argument",
    input: "prose",
    grading: "pending human review with rubric; AI feedback is advisory",
    aiFeedback: true,
    accessibility: "labeled prose response",
    persisted: "response, human review, immutable evidence and return schedule",
    sourceLink: true,
    mobile: true,
    export: "Lumen JSON",
    runtime: [],
  },
] as const;
export function validateActivity(
  value: unknown,
  sourceIds: string[],
): Omit<Activity, "id"> {
  const a = value as Activity;
  if (
    !a ||
    typeof a !== "object" ||
    Object.keys(a).some(
      (k) =>
        ![
          "title",
          "kind",
          "prompt",
          "answer",
          "tolerance",
          "explanation",
          "hint",
          "rubric",
          "sourceId",
        ].includes(k),
    ) ||
    !primitives.some((p) => p.kind === a.kind) ||
    !["title", "prompt", "answer", "explanation", "hint", "sourceId"].every(
      (k) => typeof (a as unknown as Record<string, unknown>)[k] === "string",
    ) ||
    !a.title.trim() ||
    !a.prompt.trim() ||
    !sourceIds.includes(a.sourceId)
  )
    throw new Error(
      "Activity must use an implemented primitive and a selected source. Executable code and unknown fields are refused.",
    );
  if (
    a.tolerance !== undefined &&
    (!Number.isFinite(a.tolerance) || a.tolerance < 0)
  )
    throw new Error("Numeric tolerance must be finite and nonnegative.");
  if (
    a.kind === "number" &&
    (!a.answer.trim() || !Number.isFinite(Number(a.answer)))
  )
    throw new Error("Numeric answer must be a finite number.");
  if (a.kind === "code" && !a.answer.trim())
    throw new Error("Code prediction needs an expected output.");
  if (
    a.kind === "argument" &&
    (typeof a.rubric !== "string" || !a.rubric.trim())
  )
    throw new Error("Arguments require a review rubric.");
  return a;
}
