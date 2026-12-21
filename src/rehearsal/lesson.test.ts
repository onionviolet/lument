import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { newItem, saveCollection, type ChoiceItem } from "../assessment";
import { exportBackup } from "../backup";
import { importGuide } from "../guide";
import { blank } from "../model";
import type { StudySheet } from "../study-sheet";
import { matchesMeaning, meaningKey, observe, reopen, tally, savedState } from "./lesson";
import defaultLesson from "../../studio/examples/rehearsal/train-station.lesson.json";

it("resumes the marked subset by ID and keeps recall results across an editorial edit", () => {
  const lesson = defaultLesson;
  const cai = lesson.items.find(item => item.id === "cai")!;
  const current = { ...reopen(lesson), current: "cai", repeat: ["jiu", "cai"], again: ["cai", "jiu"], mode: "recall" as const };
  const progress = observe(current, cai, "match");
  const edited = { ...lesson, items: [...lesson.items].reverse().map(item =>
    item === cai ? { ...cai, exampleMeaning: "It wasn't until eight that I found the ticket gate." } : item) };
  const resumed = reopen(edited, progress, lesson);

  expect(resumed).toMatchObject({ current: "cai", order: progress.order, repeat: ["jiu", "cai"], mode: "recall", result: "match" });
  expect(savedState.parse(JSON.parse(JSON.stringify(resumed)))).toEqual(resumed);
  expect(tally(edited, resumed)).toEqual({ seen: new Set(["cai"]), matched: 1, attempted: 1, assisted: 0 });
});

it("keeps prior exposure and invalidates current recall when the meaning key changes", () => {
  const lesson = defaultLesson;
  const first = lesson.items[0];
  const attempted = observe(reopen(lesson), first, "match");
  const edited = { ...lesson, items: [{ ...first, meaning: "a reservation", accepted: [] }, ...lesson.items.slice(1)] };
  const resumed = reopen(edited, attempted, lesson);
  expect(resumed.result).toBeNull();
  expect(resumed.evidence).toEqual(attempted.evidence);
  expect(tally(edited, resumed)).toMatchObject({ seen: new Set([first.id]), matched: 0, attempted: 0 });
  expect(tally(edited, observe(resumed, edited.items[0], "assisted"))).toMatchObject({ matched: 0, attempted: 0, assisted: 1 });
});

it("resumes at the next surviving cue when an edited repeat queue was removed", () => {
  const lesson = defaultLesson;
  const progress = { ...reopen(lesson), current: "cai", repeat: ["cai", "jiu"], again: ["cai", "jiu"] };
  const edited = { ...lesson, items: lesson.items.filter(item => !progress.again.includes(item.id)) };
  const resumed = reopen(edited, progress, lesson);
  expect(resumed).toMatchObject({ current: "fangbian", repeat: null, again: [] });
});

const out = process.env.REHEARSAL_PROOF_OUT;
it.skipIf(!out)("writes a synthetic matched Desk backup from the same rehearsal lesson", async () => {
  const lesson = defaultLesson;
  const courseId = lesson.id;
  const sourceText = readFileSync(new URL("../../studio/examples/rehearsal/train-station.md", import.meta.url), "utf8");
  const sheet: StudySheet = {
    schema: "lumen-study-sheet-2", id: lesson.id, title: lesson.title,
    source: { label: "The 8:10 train", file: lesson.source },
    styles: [{ id: "station", name: "Mandarin at the station", lesson: {
      idea: "Read the term, pinyin and meaning together.",
      spot: "The first half of each item gives the word and its meaning.",
      move: "Read the examples in order. Open a worked example when you want the translation.",
      why: "Each word appears in a short station conversation or vocabulary note.",
      trap: "Notice how 才 and 就 change the timing implied by a sentence.",
    } }],
    questions: lesson.items.map(item => ({
      id: item.id, style: "station", prompt: `**${item.hanzi}** · ${item.pinyin} · ${item.meaning}`,
      steps: [`${item.example} ${item.exampleMeaning}`],
      teach: item.meaning, ref: { label: item.source, locator: item.id },
    })),
  };
  const w = blank();
  w.courses = [{ id: courseId, title: lesson.title, subject: "Mandarin", description: "Synthetic station lesson.",
    objectives: [], questionCollectionIds: ["station-questions"] }];
  const workspace = importGuide(w, sheet, { courseId, review: { name: lesson.source, text: sourceText } }).workspace;
  const guide = workspace.guides![0];
  const original = workspace.sources.find(entry => entry.id === guide.sourceId)!;
  const items = lesson.items.map((item, index): ChoiceItem => {
    const other = lesson.items[(index + 1) % lesson.items.length];
    const choice = newItem({ id: original.id, revision: original.current, title: original.title, excerpt: item.example });
    return { ...choice, id: "desk-" + item.id, prompt: `What does ${item.hanzi} mean in this lesson?`,
      options: [item, other].map(entry => ({ id: entry.id, text: entry.meaning, rationale: entry.exampleMeaning })),
      key: [item.id], explanation: item.exampleMeaning,
      meta: { status: "reviewed", guideRef: { guideId: guide.id, revisionId: guide.current, itemId: item.id } } };
  });
  const filled = saveCollection(workspace, { id: "station-questions", title: lesson.title, items, updated: Date.now() });
  const { blob, missing } = await exportBackup(filled, async () => undefined);
  expect(missing).toEqual([]);
  mkdirSync(out!, { recursive: true });
  writeFileSync(join(out!, "rehearsal-desk.lumen.zip"), Buffer.from(await blob.arrayBuffer()));
});

it("accepts ending punctuation and queues a recall miss for repeat without moving its key", () => {
  const first = { ...defaultLesson.items[0], meaning: "to reserve.", accepted: ["to book"] };
  expect(["to reserve", "to reserve.", "To book!", "to book。"].every(answer => matchesMeaning(first, answer))).toBe(true);
  expect(matchesMeaning(first, "to reserve a table")).toBe(false);
  expect(meaningKey(first)).toContain("to reserve.");
  const start = reopen(defaultLesson);
  const missed = observe(observe(start, defaultLesson.items[0], "miss"), defaultLesson.items[0], "miss");
  expect(missed.again).toEqual([defaultLesson.items[0].id]);
  expect(observe(start, defaultLesson.items[0], "assisted").again).toEqual([]);
});
