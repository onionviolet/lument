import { it, expect } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { blank } from "./model";
import {
  newItem,
  saveCollection,
  ruleFor,
  answerRun,
  startRun,
  submitRun,
  type ChoiceFormat,
  type ChoiceItem,
} from "./assessment";
import {
  buildLearnerPractice,
  matchingPractice,
  responseComplete,
} from "./quiz-practice";
import { exportBackup } from "./backup";
const formats: ChoiceFormat[] = [
  "single-choice",
  "multiple-response",
  "category-sort",
  "options-table",
  "build-list",
  "ordering",
  "fill-blank",
  "exact-text",
  "numeric",
];
function fixture() {
  let w = blank();
  const text =
    "SYNTHETIC ENGINEERING FIXTURE. Blue widgets are round. Red widgets have corners. These are not clinical questions.";
  w.sources = [
    {
      id: "flow-source",
      title: "SYNTHETIC widget rules",
      location: "synthetic",
      author: "fixture",
      kind: "text",
      current: "r1",
      missing: false,
      revisions: [
        {
          id: "r1",
          text,
          original: text,
          name: "synthetic.txt",
          created: 1,
          modified: 1,
        },
      ],
    },
  ];
  const source = {
    id: "flow-source",
    revision: "r1",
    title: "SYNTHETIC widget rules",
    excerpt: text,
  };
  const options = [
    { id: "a", text: "Blue", rationale: "SYNTHETIC blue explanation." },
    { id: "b", text: "Red", rationale: "SYNTHETIC red explanation." },
    {
      id: "c",
      text: "Neither",
      rationale: "SYNTHETIC distractor explanation.",
    },
  ];
  const items = formats.map((format, i): ChoiceItem => {
    const q: ChoiceItem = {
      ...newItem(source),
      id: "flow-" + i,
      prompt: `SYNTHETIC ${format}: apply the widget rule.`,
      format,
      rule: ruleFor(format),
      options: structuredClone(options),
      key: ["a"],
      explanation:
        "SYNTHETIC: blue widgets are round; red widgets have corners.",
      hints: ["SYNTHETIC hint: use the widget rule."],
      meta: { status: "reviewed", keyOrigin: "learner", starred: i === 0 },
    };
    if (format === "multiple-response") q.key = ["a", "b"];
    if (format === "category-sort" || format === "options-table") {
      q.rows = [
        {
          id: "x",
          text: "Round widget",
          rationale: "Blue is correct; red describes a widget with corners.",
        },
        {
          id: "y",
          text: "Widget with corners",
          rationale: "Red is correct; blue describes a round widget.",
        },
      ];
      q.key = ["x=a", "y=b"];
    }
    if (format === "ordering") {
      q.key = ["a", "b", "c"];
      q.case = {
        id: "ordering-case",
        text: "SYNTHETIC case: use blue, then red, then neither.",
      };
    }
    if (format === "build-list") q.key = ["a", "b"];
    if (format === "fill-blank") {
      q.options = [
        {
          id: "answer",
          text: "blue",
          rationale: "Synthetic accepted wording.",
        },
      ];
      q.key = ["answer"];
    }
    if (format === "exact-text") {
      q.options = [
        {
          id: "answer",
          text: "Blue\nRed",
          rationale: "Synthetic exact output.",
        },
      ];
      q.key = ["answer"];
    }
    if (format === "numeric") {
      q.options = [
        { id: "unit", text: "widgets", rationale: "Synthetic unit." },
      ];
      q.key = ["12", "0.1"];
    }
    return q;
  });
  w = saveCollection(w, {
    id: "flow-collection",
    title: "SYNTHETIC full quiz flow",
    items,
    updated: 1,
  });
  w.questionCollections!.push({
    id: "held-collection",
    title: "SYNTHETIC held",
    items: [{ ...items[0], id: "held", meta: { status: "draft" } }],
    updated: 1,
  });
  return w;
}
it("filters runnable questions across subjects without searching answer keys or explanations", () => {
  const w = fixture();
  expect(matchingPractice(w, {})).toHaveLength(9);
  expect(matchingPractice(w, { query: "full quiz" })).toHaveLength(9);
  expect(matchingPractice(w, { query: "distractor explanation" })).toEqual([]);
  expect(matchingPractice(w, { format: "category-sort" })).toHaveLength(1);
  expect(matchingPractice(w, { collectionId: "held-collection" })).toHaveLength(
    0,
  );
  expect(matchingPractice(w, { starred: true })).toHaveLength(1);
});
it("keeps tried and untried selection based on saved attempts and leaves frozen history unchanged", () => {
  let w = fixture();
  const c = w.questionCollections![0];
  w = startRun(w, c, "test", [c.items[0]], 0, 1000);
  const id = w.assessmentRuns!.at(-1)!.id;
  w = answerRun(w, id, c.items[0].id, ["b"], 1100);
  w = submitRun(w, id, 1200);
  const history = structuredClone(w.questionAttempts);
  expect(matchingPractice(w, { history: "seen" }).map((p) => p.q.id)).toEqual([
    "flow-0",
  ]);
  expect(matchingPractice(w, { history: "new" })).toHaveLength(8);
  buildLearnerPractice(w, {}, 100);
  expect(w.questionAttempts).toEqual(history);
});
it("bounds session sizes and never expands a search selection to unseen case siblings", () => {
  const w = fixture();
  expect(buildLearnerPractice(w, {}, NaN, () => 0).items).toHaveLength(9);
  expect(buildLearnerPractice(w, {}, -10, () => 0).items).toHaveLength(1);
  expect(
    buildLearnerPractice(w, { query: "ordering" }, 100, () => 0).items.map(
      (p) => p.q.format,
    ),
  ).toEqual(["ordering"]);
});
it("counts multipart response completion without treating wrong answers as absent", () => {
  const c = fixture().questionCollections![0].items;
  for (const q of c.filter((q) =>
    ["category-sort", "options-table"].includes(q.format),
  )) {
    expect(responseComplete(q, ["x=b"])).toBe(false);
    expect(responseComplete(q, ["x=b", "y=a"])).toBe(true);
  }
  const order = c.find((q) => q.format === "ordering")!;
  expect(responseComplete(order, ["a"])).toBe(false);
  expect(responseComplete(order, ["c", "b", "a"])).toBe(true);
  const mr = c.find((q) => q.format === "multiple-response")!;
  expect(responseComplete(mr, ["a"])).toBe(false);
  expect(responseComplete(mr, ["b", "c"])).toBe(true);
  expect(
    responseComplete(
      c.find((q) => q.format === "build-list")!,
      ["b"],
    ),
  ).toBe(true);
  const exact = c.find((q) => q.format === "exact-text")!;
  expect(responseComplete(exact, [])).toBe(false);
  expect(responseComplete(exact, [""])).toBe(true);
});
it.skipIf(!process.env.QUIZ_FLOW_OUT)(
  "writes the isolated full quiz-flow backup",
  async () => {
    const out = process.env.QUIZ_FLOW_OUT!;
    mkdirSync(out, { recursive: true });
    const w = fixture();
    const b = await exportBackup(w, async () => undefined);
    writeFileSync(
      `${out}/synthetic.lumen.zip`,
      new Uint8Array(await b.blob.arrayBuffer()),
    );
    writeFileSync(`${out}/expected.json`, JSON.stringify(w));
  },
);
