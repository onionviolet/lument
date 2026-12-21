import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { answerRun, blankFor, checkPractice, saveCollection, submitRun, type ChoiceFormat, type ChoiceItem } from "../assessment";
import { exportBackup, readBackup } from "../backup";
import { importGuide } from "../guide";
import { blank } from "../model";
import type { StudySheet } from "../study-sheet";
import { beginDrill, guideChoices, isWideDrill } from "./drill";

// A synthetic two-tone strip, dark on the left and light on the right.
const strip = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMgAAABQCAAAAAB5BmVsAAAAXUlEQVR4nO3PQREAAAgDoHWyfxej2GLnAxqQKdiCiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiHyKHFhZk7DxaBzjAAAAAElFTkSuQmCC";
const sheet: StudySheet = {
  schema: "lumen-study-sheet-2", id: "strip-guide", title: "SYNTHETIC strip guide",
  source: { label: "SYNTHETIC two-tone strip" },
  styles: [{ id: "tones", name: "Two tones", lesson: {
    idea: "Compare the tones on a strip.", spot: "Look for the dividing line.",
    move: "Read from left to right.", why: "Each half has one tone.", trap: "Check which way the strip faces.",
  } }],
  questions: ["Locate the two ends.", "Sort patches by tone.", "Record the pattern in a table.",
    "Locate the dark patch.", "Compare the edges.", "Trace the strip from left to right."].map((prompt, i) => ({
    id: `Q${i + 1}`, style: "tones", prompt, steps: ["Find the dividing line.", "Compare the two sides."],
    teach: "The left half of this strip is dark. The right half is light.",
    ...(i === 2 ? { patternTable: { head: ["Position", "Tone"], rows: [["Left", "Dark"], ["Right", "Light"]] } } : {}),
  })),
};

function workspace() {
  const base = blank();
  const courseId = "strip-course";
  base.courses = [{ id: courseId, title: "SYNTHETIC strips", subject: "Patterns", description: "", objectives: [],
    questionCollectionIds: ["strip-questions"] }];
  const review = { name: "synthetic-strip.txt", text: "SYNTHETIC strip. Left is dark. Right is light." };
  const w = importGuide(base, sheet, { courseId, review }).workspace;
  const guide = w.guides![0];
  const source = w.sources.find(s => s.id === guide.sourceId)!;
  const question = (format: ChoiceFormat, itemId: string, prompt: string): ChoiceItem => ({
    ...blankFor(format, { id: source.id, revision: source.current, title: source.title, excerpt: review.text }),
    id: itemId + "-" + format, prompt, explanation: "The left half is dark and the right half is light.",
    meta: { status: "reviewed", guideRef: { guideId: guide.id, revisionId: guide.current, itemId } },
  });
  const tones = [{ id: "dark", text: "Dark", rationale: "Left half." }, { id: "light", text: "Light", rationale: "Right half." }];
  const rows = [{ id: "left", text: "Left patch", rationale: "The strip starts dark." },
    { id: "right", text: "Right patch", rationale: "The strip ends light." }];
  const wide: ChoiceItem[] = [
    { ...question("category-sort", "Q2", "Sort the patches by tone."), options: tones, rows, key: ["left=dark", "right=light"] },
    { ...question("options-table", "Q3", "Which tone appears at each position?"), options: tones, rows, key: ["left=dark", "right=light"] },
    { ...question("hotspot", "Q4", "Select a point in the dark half of the strip."),
      options: [{ id: "target", text: "Dark half", rationale: "Left of the dividing line." }], key: ["0", "0", "50", "100"],
      image: { src: strip, alt: "SYNTHETIC strip with a dark left half and a light right half" } },
  ];
  const items = wide.flatMap(q => [q, { ...question("single-choice", q.meta!.guideRef!.itemId, "Which tone is on the left?"),
    options: tones, key: ["dark"] }]);
  return saveCollection(w, { id: "strip-questions", title: "SYNTHETIC strip questions", updated: 1, items });
}

it("includes reviewed linked wide and narrow questions, of any format, excluding draft and stale links", () => {
  const w = workspace();
  const guide = w.guides![0];
  const bank = w.questionCollections![0].items;
  const q = bank[0];
  bank.push({ ...q, id: "Q4-matching", format: "matching" },
    { ...q, id: "draft-wide", meta: { ...q.meta, status: "draft" } },
    { ...q, id: "stale-wide", meta: { ...q.meta, guideRef: { ...q.meta!.guideRef!, revisionId: "old" } } });
  expect(guideChoices(w, guide).map(link => link.q.id)).toEqual([
    "Q2-category-sort", "Q2-single-choice", "Q3-options-table", "Q3-single-choice", "Q4-hotspot", "Q4-single-choice", "Q4-matching",
  ]);
});

it("widens only for the current wide question and resets on the next choice or return", () => {
  const w = workspace();
  const formats = guideChoices(w, w.guides![0]).map(link => link.q.format);
  expect([undefined, ...formats, undefined].map(isWideDrill)).toEqual([false, true, false, true, false, true, false, false]);
});

it("restores all three checked wide answers with one practice run and their collection of origin", async () => {
  const w = workspace();
  const guide = w.guides![0];
  const questions = guideChoices(w, guide).filter(link => isWideDrill(link.q.format));
  const { runId, next } = beginDrill(w, guide, "Q2", questions, new Set(["Q2-category-sort"]));
  let checked = next;
  for (const { q } of questions) {
    const response = q.format === "hotspot" ? ["75", "50"] : q.key;
    checked = checkPractice(answerRun(checked, runId, q.id, response), runId, q.id);
  }
  const { blob } = await exportBackup(submitRun(checked, runId), async () => undefined);
  const restored = (await readBackup(blob)).workspace;
  expect(restored.assessmentRuns).toHaveLength(1);
  expect(restored.assessmentRuns![0]).toMatchObject({ id: runId, mode: "practice", submitted: expect.any(Number) });
  const attempts = restored.questionAttempts!;
  expect(attempts.map(a => [a.snapshot.format, a.correct])).toEqual([
    ["category-sort", true], ["options-table", true], ["hotspot", false],
  ]);
  expect(attempts.every(a => a.runId === runId && a.collectionId === "strip-questions")).toBe(true);
  expect(attempts[0].assistance).toBe("revealed");
});

const out = process.env.DESK_WIDE_PROOF_OUT;
it.skipIf(!out)("writes the synthetic wide-format desk backup", async () => {
  const { blob, missing } = await exportBackup(workspace(), async () => undefined);
  expect(missing).toEqual([]);
  const restored = await readBackup(blob);
  expect(guideChoices(restored.workspace, restored.workspace.guides![0])).toHaveLength(6);
  mkdirSync(out!, { recursive: true });
  writeFileSync(join(out!, "desk-wide.lumen.zip"), Buffer.from(await blob.arrayBuffer()));
});
