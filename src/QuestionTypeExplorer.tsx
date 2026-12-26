import type { Refusable } from "./useWorkspace";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { activeTest, NREMT_DOMAINS, startRun, type ChoiceFormat } from "./assessment";
import { buildPractice, originsOf, pool } from "./emt";
import { FORMATS } from "./formats";
import type { Workspace } from "./model";
import { buildLearnerPractice, matchingPractice } from "./quiz-practice";

export const examples = [
  {
    format: "single-choice",
    action: "Pick the best option for the exact task in the prompt.",
    variants: [
      ["Best match", "Which box matches all three labels?", "Only one box needs to match every stated label.", "Red / square / large; red / round / large; blue / square / large", "For a large red square, choose the first box. The round box matches size and color, but misses shape."],
      ["First step", "What should happen first when a returned item arrives?", "Look for the first step in the given procedure. A useful action can be wrong if it belongs later.", "Record the parcel ID; shelve the parcel; send a receipt", "If the procedure begins with logging the ID, record it first. Shelving is useful after it is logged."],
    ],
  },
  {
    format: "multiple-response",
    action: "Select the requested number of correct options. Check each choice against the same prompt.",
    variants: [
      ["Select two", "Select two items needed to label a parcel.", "Count your selections and check that both meet the condition.", "Address label; marker; packing slip; tape measure", "Pick the address label and marker. Both are used to put the address on the parcel."],
      ["Select three", "Select three labels that describe a shipment's contents.", "A label can apply to a shipment but still describe something other than its contents.", "Books; cables; folders; express; tracked", "Books, cables and folders describe what is inside. Express and tracked describe how it travels."],
    ],
  },
  {
    format: "category-sort",
    action: "Place each item in one category. Order within a category does not matter.",
    variants: [
      ["Separate two groups", "Sort each entry into Items received or Items sent.", "Read the group labels first. Each entry needs one destination.", "Arrived Monday; posted Tuesday; accepted at the desk", "Received: Arrived Monday and Accepted at the desk. Sent: Posted Tuesday."],
      ["Compare three groups", "Sort entries into Received, Sent or Pending.", "A third group gives entries that do not belong in either finished category a place to go.", "Arrived Monday; posted Tuesday; waiting for pickup", "Waiting for pickup belongs in Pending. The other two stay Received and Sent."],
    ],
  },
  {
    format: "options-table",
    action: "Make one choice per row. Read the column headings before answering.",
    variants: [
      ["Classify each row", "For each entry, mark whether it is Complete or Incomplete.", "Apply the headings separately to every row. A column can be correct more than once.", "Row 1: address and label; Row 2: address only; Row 3: address and label", "Rows 1 and 3 are Complete. Row 2 is Incomplete under the same rule."],
      ["Complete each sentence", "Choose a word from the column headings to fill each blank.", "Read each completed sentence and check that it answers the prompt.", "Columns: Received / Sent. Rows: “The inbound parcel was ___” and “The outbound parcel was ___.”", "Received completes the first sentence, and Sent completes the second."],
    ],
  },
  {
    format: "build-list",
    action: "Choose the needed steps and place them in order.",
    variants: [
      ["Pick and order steps", "Build the packing sequence from the available steps.", "Unused choices are allowed. Check which steps belong and which must happen first.", "Pack; seal; apply the label; open the sealed parcel", "Pack, seal, then label. Opening the sealed parcel undoes the second step."],
      ["Leave out an extra step", "Build the sequence for a parcel that already has a label.", "The changed detail may remove a step that was needed in the original situation.", "Pack; seal; print a duplicate label", "Pack and seal. The parcel already has the required label, so printing a duplicate is unnecessary."],
    ],
  },
] as const satisfies readonly {
  format: ChoiceFormat;
  action: string;
  variants: readonly (readonly [string, string, string, string, string])[];
}[];

type Format = typeof examples[number]["format"];
type Place = { format: Format; variant: number; revealed: boolean };
const defaultPlace: Place = { format: "category-sort", variant: 0, revealed: false };
const count = 3;
const emtDomains = NREMT_DOMAINS.map(({ id }) => id);

export function typePracticeScope(collectionId?: string) {
  if (!collectionId?.startsWith("quiz:question-types:")) return undefined;
  const parts = collectionId.split(":");
  const format = examples.find((example) => example.format === parts.at(-1))?.format;
  if (!format || parts.length < 4) return undefined;
  return { scope: parts.slice(2, -1).join(":"), format };
}

function readPlace(scope: string, format?: Format): Place {
  try {
    const saved = JSON.parse(sessionStorage.getItem("lumen.question-types." + scope + (format ? ":" + format : "")) || "null");
    const example = examples.find((entry) => entry.format === saved?.format);
    if (example) return { format: example.format, variant: saved.variant === 1 ? 1 : 0, revealed: saved.revealed === true };
  } catch { /* Use the default when tab storage is unavailable. */ }
  return format ? { ...defaultPlace, format } : defaultPlace;
}

export function QuestionTypeExplorer({ w, courseId, returnFormat, change, openRun }: {
  w: Workspace;
  courseId?: string;
  returnFormat?: Format;
  change: (next: Workspace) => Refusable;
  openRun: (id: string) => void;
}) {
  const scope = courseId ? `course:${courseId}` : "emt";
  const [place, setPlace] = useState(() => readPlace(scope, returnFormat));
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const example = examples.find((entry) => entry.format === place.format)!;
  const other = example.variants[1 - place.variant];
  const [variantTitle, prompt, detail, choices, answer] = example.variants[place.variant];
  const collectionId = `quiz:question-types:${scope}:${place.format}`;
  const unfinished = w.assessmentRuns?.find((run) => run.collectionId === collectionId && run.submitted === undefined);
  const filter = { nremtOnly: true, domains: emtDomains, formats: [place.format] };
  const ready = useMemo(() => (courseId
    ? matchingPractice(w, { courseId, format: place.format })
    : pool(w, { nremtOnly: true, domains: emtDomains, formats: [place.format] })).length, [w, courseId, place.format]);

  useEffect(() => {
    if (!returnFormat) return;
    const frame = requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [returnFormat]);

  function choose(next: Place) {
    setPlace(next);
    setError("");
    try {
      const value = JSON.stringify(next);
      sessionStorage.setItem("lumen.question-types." + scope, value);
    } catch { /* Local selection still works. */ }
  }

  function drill() {
    if (activeTest(w)) return;
    try {
      sessionStorage.setItem("lumen.question-types." + scope + ":" + place.format, JSON.stringify(place));
    } catch { /* The drill still starts when tab storage is unavailable. */ }
    if (unfinished) {
      openRun(unfinished.id);
      return;
    }
    try {
      const built = courseId
        ? buildLearnerPractice(w, { courseId, format: place.format }, count)
        : buildPractice(w, filter, count, "even");
      if (!built.items.length) return;
      const items = built.items.map(({ q }) => q);
      const time = Date.now();
      const next = startRun(w, { id: collectionId, title: FORMATS[place.format].label, items, updated: time },
        "practice", items, 0, time, { origins: originsOf(built.items), profile: built.profile });
      if (change(next) === false) return;
      openRun(next.assessmentRuns!.at(-1)!.id);
    } catch (error) {
      setError((error as Error).message);
    }
  }

  return <section className="panel question-type-explorer" aria-labelledby={headingId}>
    <h2 id={headingId} ref={heading} tabIndex={-1}>Explore question types</h2>
    <div className="workspace-tabs" role="group" aria-label="Question types">
      {examples.map(({ format }) => <button key={format} type="button" aria-pressed={place.format === format}
        onClick={() => choose({ format, variant: 0, revealed: false })}>{FORMATS[format].label}</button>)}
    </div>
    <p>{example.action}</p>
    <div className="question-type-examples" aria-label="Example variations">
      <div>
        <h3>{variantTitle}</h3>
        <p>{prompt}</p>
        <p className="muted">{detail}</p>
        <p>{choices}</p>
        <button className="quiet" type="button" aria-expanded={place.revealed}
          onClick={() => choose({ ...place, revealed: !place.revealed })}>
          {place.revealed ? "Hide worked example" : "Show worked example"}
        </button>
        {place.revealed && <p>{answer}</p>}
      </div>
      <div>
        <h3>{other[0]}</h3>
        <p>{other[1]}</p>
        <button className="quiet" type="button" onClick={() => choose({ ...place, variant: 1 - place.variant, revealed: false })}>
          Explore {other[0].toLowerCase()}
        </button>
      </div>
    </div>
    <div className="row wrap">
      <button className="primary" type="button" disabled={(!ready && !unfinished) || !!activeTest(w)} onClick={drill}>
        {unfinished ? "Resume practice" : ready ? `Practice this type (${Math.min(count, ready)})` : "Practice this type"}
      </button>
      <small className="muted">{ready ? `${ready} reviewed ${ready === 1 ? "question" : "questions"} available` : "No reviewed questions of this type yet."}</small>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
