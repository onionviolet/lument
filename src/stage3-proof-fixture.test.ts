// Writes the synthetic stage 3 proof backup (courses, a course guide, exam profiles, a submitted
// rehearsal with parts and misses, grouped collections) into work/stage3-proof/ (git-ignored).
// Runs only when STAGE3_PROOF_OUT is set; `npm run proof` sets it for the accessibility scan.
import { it } from "vitest";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { answerRun, blankFor, newItem, saveCollection, startRun, submitRun, type ChoiceItem } from "./assessment";
import { exportBackup } from "./backup";
import { newExamProfile, saveExamProfile } from "./exam-profile";
import { importGuide } from "./guide";
import { blank, newCard, newSet, type Workspace } from "./model";
import { buildRehearsal } from "./rehearsal";

const out = process.env.STAGE3_PROOF_OUT;
it.skipIf(!out)("writes the synthetic stage 3 proof backup", async () => {
  const T = Date.UTC(2026, 11, 3, 15);
  const sheet = JSON.parse(readFileSync(new URL("../studio/examples/number-theory-review.sheet.json", import.meta.url), "utf8"));
  let w: Workspace = blank();
  w.courses = [
    { id: "c-num", title: "Number theory (synthetic)", subject: "Math", description: "Synthetic course for design review.", objectives: [] },
    { id: "c-bio", title: "Cell biology (synthetic)", subject: "Biology", description: "Synthetic course.", objectives: [] },
  ] as any;
  w = importGuide(w, sheet, { now: T, courseId: "c-num" }).workspace;
  const guide = w.guides![0];
  const rev = guide.revisions.at(-1)!;
  const source = { id: "s-num", revision: "r1", title: "Synthetic number theory notes", excerpt: "SYNTHETIC passage on remainders" };
  w.sources = [{ id: "s-num", title: "Synthetic number theory notes", location: "synthetic", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: "SYNTHETIC passage on remainders and the Euclidean algorithm.", original: "x", name: "num.txt", modified: 1, created: 1 }] }] as any;

  let n = 0;
  const choice = (prompt: string, guideItem?: string): ChoiceItem => ({
    ...newItem(source), id: "q" + ++n, prompt,
    options: ["a", "b", "c", "d"].map((id, i) => ({ id, text: `Synthetic option ${i + 1}`, rationale: "Synthetic rationale." })),
    key: ["b"], explanation: "Synthetic explanation.",
    meta: { status: "reviewed", ...(guideItem ? { guideRef: { guideId: guide.id, revisionId: rev.id, itemId: guideItem } } : {}) },
  } as ChoiceItem);
  const written = (prompt: string): ChoiceItem => ({
    ...blankFor("short-answer", source), id: "q" + ++n, prompt,
    options: [{ id: "p1", text: "Names the remainder rule", rationale: "" }, { id: "p2", text: "Shows one worked step", rationale: "" }],
    key: ["p1", "p2"], explanation: "SYNTHETIC model answer.", meta: { status: "reviewed" },
  } as ChoiceItem);
  const guideItems = rev.sheet.questions.map((q: any) => q.id).slice(0, 6);
  const bank = [
    ...guideItems.map((id: string, i: number) => choice(`SYNTHETIC: remainder question ${i + 1} drafted from guide item ${id}?`, id)),
    ...Array.from({ length: 6 }, (_, i) => choice(`SYNTHETIC: unlinked practice question ${i + 1}?`)),
    written("SYNTHETIC: explain why 17 squared leaves remainder 4 mod 5."),
    written("SYNTHETIC: describe one step of the Euclidean algorithm."),
  ];
  // The shelf walk needs solvable variants. Keep the standard proof fixture unchanged.
  if (process.env.SHELF_LESSON_PROOF) {
    const variants: [string, string[], string][] = [
      ["What is the remainder when 12² is divided by 5?", ["2", "4", "0", "1"], "12 leaves 2. Square that remainder to get 4."],
      ["Powers of 3 repeat every six steps modulo 7. What is 3¹⁴ mod 7?", ["3", "2", "4", "6"], "14 = 2 × 6 + 2, so use 3². Dividing 9 by 7 leaves 2."],
      ["After one Euclidean step, which pair replaces (252, 198)?", ["(252, 54)", "(198, 54)", "(198, 1)", "(54, 0)"], "252 = 1 × 198 + 54. Keep the divisor and the remainder."],
    ];
    variants.forEach(([prompt, options, explanation], i) => {
      const q = bank[i];
      q.prompt = prompt;
      q.explanation = explanation;
      q.options = q.options.map((o, j) => ({ ...o, text: options[j], rationale: "" }));
    });
  }
  w = saveCollection(w, { id: "col-num", title: "Number theory · Remainders", items: bank, updated: T } as any);
  // Unlinked collections in folders, for Library grouping and filing.
  const loose = (id: string, title: string, k: number) => saveCollection(w, { id, title, updated: T,
    items: Array.from({ length: k }, (_, i) => ({ ...choice(`SYNTHETIC ${title} item ${i + 1}?`) })) } as any);
  for (const [id, title, k] of [["col-b1", "Cell biology · Membranes", 4], ["col-b2", "Cell biology · Organelles", 3], ["col-m1", "Misc · Warm-up", 2]] as const) w = loose(id, title, k);
  w.courses[0] = { ...w.courses[0], questionCollectionIds: ["col-num"] } as any;

  // Exam profiles: one with known parts, one mostly unknown.
  let p = newExamProfile("Number theory midterm (synthetic)", "c-num", T, "p-mid");
  const k = <V,>(value: V) => ({ value, from: "Synthetic syllabus p. 2" });
  p = { ...p, durationMinutes: k(30), parts: [
    { id: "a", label: "Part A · Multiple choice", format: k("single-choice"), count: k(6), points: k(30) },
    { id: "b", label: "Part B · Short answer", format: k("short-answer"), count: k(2), points: k(20) },
    { id: "c", label: "Part C · Proof", format: k("essay"), count: k(1), points: k(50) },
  ] } as any;
  w = saveExamProfile(w, p, T);
  w = saveExamProfile(w, newExamProfile("Final exam (synthetic)", "c-num", T, "p-final"), T);

  // A submitted rehearsal with misses in each part.
  const plan = buildRehearsal(w, p, { seed: 7, now: T });
  w = startRun(w, w.questionCollections![0], "test", plan.built.items.map((x) => x.q), 30 * 60, T, { profile: plan.built.profile });
  const run = w.assessmentRuns!.at(-1)!;
  run.items.forEach((q, i) => {
    if (q.format === "short-answer") w = answerRun(w, run.id, q.id, ["SYNTHETIC written answer about remainders."], T + 60 + i);
    else w = answerRun(w, run.id, q.id, i % 2 ? ["b"] : ["c"], T + 60 + i);
  });
  w = submitRun(w, run.id, T + 20 * 60);

  // Study sets for Today.
  const set = (title: string, terms: [string, string][]) => ({ ...newSet(title), cards: terms.map(([term, def]) => ({ ...newCard(), term, definition: def })) });
  w.sets = [set("Number theory terms (synthetic)", [["Modulus", "The divisor in a remainder."], ["GCD", "Greatest common divisor."], ["Coprime", "GCD of 1."]]),
    set("Organelles (synthetic)", [["Mitochondrion", "Synthetic definition."], ["Ribosome", "Synthetic definition."]])] as any;
  w.courses[0] = { ...w.courses[0], studySetIds: [w.sets[0].id] } as any;
  w.courses[1] = { ...w.courses[1], studySetIds: [w.sets[1].id] } as any;

  const { blob } = await exportBackup(w, async () => undefined);
  mkdirSync(out!, { recursive: true });
  writeFileSync(join(out!, "stage3.lumen.zip"), Buffer.from(await blob.arrayBuffer()));
});
