import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { exportBackup, readBackup } from "../backup";
import { blank } from "../model";
import { merge } from "../storage";
import {
  acceptRevision, nextCase, attemptPrint, timingPair, choicePrint, fileCourse, fileStudyResume, latestRevision, manuscript, openSession, prepareRevision, recallOf, shuffledOptions,
  saveSession, sessionSelection, useLatestSort, validFileCourse, vocabularyEvidence, type FileCourse, type SortSession, type VocabularySession,
} from "./course-file";
import { observe, tally } from "./lesson";
import fixture from "../../studio/examples/rehearsal/study-lab.course.json";

const body = (name: string) => readFileSync(new URL("../../studio/examples/rehearsal/" + name, import.meta.url), "utf8");
const sourceFiles = { "tickets.md": body("tickets.md"), "train-station.md": body("train-station.md"), "dispatch-handoff.md": body("dispatch-handoff.md") };
const fresh = async () => fileCourse(await prepareRevision(fixture, sourceFiles), 1);
const selectedSort = (record: FileCourse) => sessionSelection(record, "tag-sort").session as SortSession;

it("refuses missing or duplicate citations, false anchors in snippets and invalid answer destinations", async () => {
  await expect(prepareRevision(fixture, { "train-station.md": sourceFiles["train-station.md"] })).rejects.toThrow(/Missing source/);
  const fenced = "# Source\n\n```md\n## Anchor {#tag-rule}\nText\n```";
  expect(manuscript(fenced).sections).toEqual([]);
  await expect(prepareRevision(fixture, { ...sourceFiles, "dispatch-handoff.md": fenced })).rejects.toThrow(/Missing source/);
  await expect(prepareRevision(fixture, { ...sourceFiles, "dispatch-handoff.md":
    sourceFiles["dispatch-handoff.md"] + "\n## Duplicate {#tag-rule}\nMore text." })).rejects.toThrow(/duplicate source anchors/);
  const broken = structuredClone(fixture);
  broken.lessons[1].challenge!.placements.case = "unknown";
  await expect(prepareRevision(broken, sourceFiles)).rejects.toThrow(/valid destination/);
});

it("preserves an unfinished sort and its earlier source through a changed key, then adopts the new revision explicitly", async () => {
  const start = await fresh();
  const session = { ...selectedSort(start), variant: "gold", phase: "drill" as const, placements: { case: "north" } };
  const saved = saveSession(start, session, 2);
  const edited = structuredClone(fixture);
  edited.lessons[1].challenge!.placements.case = "south";
  const next = await prepareRevision(edited, { ...sourceFiles, "dispatch-handoff.md": sourceFiles["dispatch-handoff.md"] + "\n\nRevision two." });
  const accepted = acceptRevision(saved, next, start.latest, 3);
  expect(sessionSelection(accepted)).toMatchObject({ revision: { id: start.latest }, session });
  expect(useLatestSort(accepted, session)).toEqual(session);
  expect(useLatestSort(accepted, { ...session, phase: "worked" })).toMatchObject({
    revision: next.id, variant: "gold", placements: {}, phase: "worked",
  });
  expect(acceptRevision(accepted, next, start.latest)).toBe(accepted);
  expect(() => acceptRevision(accepted, latestRevision(start), start.latest)).toThrow(/changed while/);
});

it("invalidates meaning results only for affected anchors and carries a sibling's draft and history forward", async () => {
  const start = await fresh();
  const revision = latestRevision(start);
  const lesson = revision.file.lessons[0];
  if (lesson.kind !== "vocabulary") throw new Error("Fixture requires vocabulary first.");
  const [first, second] = lesson.items;
  const initial = sessionSelection(start).session as VocabularySession;
  const firstKey = vocabularyEvidence(first, revision);
  const secondKey = vocabularyEvidence(second, revision);
  const attemptedFirst = observe(initial.progress, first, "match", firstKey);
  const attemptedBoth = observe({ ...attemptedFirst, current: second.id, result: null }, second, "match", secondKey);
  const saved = saveSession(start, { ...initial, progress: { ...attemptedBoth, result: null, mode: "recall" }, draft: "station" });
  const updatedSource = sourceFiles["train-station.md"].replace("I booked two train tickets yesterday.", "I reserved two train tickets yesterday.");
  const next = await prepareRevision(fixture, { ...sourceFiles, "train-station.md": updatedSource });
  const accepted = acceptRevision(saved, next, start.latest);
  const resumed = sessionSelection(accepted).session as VocabularySession;
  expect(resumed.draft).toBe("station");
  expect(resumed.progress.evidence).toEqual(attemptedBoth.evidence);
  expect(tally(lesson, resumed.progress, word => vocabularyEvidence(word, next))).toMatchObject({ matched: 1, attempted: 1 });
});

it("keeps import atomic and includes source snapshots, private progress and existing notes in a v12 backup", async () => {
  const start = await fresh();
  const saved = saveSession(start, { ...selectedSort(start), phase: "drill", placements: { case: "north" } }, 2);
  const w = blank();
  w.notes.push({ id: "note-existing", title: "Existing note", body: "Still here", created: 1, updated: 1, authorship: "learner", reviewed: true });
  w.fileCourses = [saved];
  const backup = await exportBackup(w, async () => undefined);
  const restored = await readBackup(backup.blob);
  expect(restored.version).toBe(12);
  expect(restored.workspace).toEqual(w);
  expect(merge(blank(), restored.workspace).fileCourses).toEqual([saved]);
  expect(() => merge({ ...blank(), fileCourses: [saved] }, restored.workspace)).toThrow(/File course IDs overlap/);
  const tampered = structuredClone(w);
  tampered.fileCourses![0].revisions[0].sources["dispatch-handoff.md"] += "\nContent swapped.";
  await expect(readBackup((await exportBackup(tampered, async () => undefined)).blob)).rejects.toThrow(/integrity check/);
});

it("pins an unfinished draft to its original passage and rejects changing a saved lesson's type", async () => {
  const start = await fresh();
  const selected = sessionSelection(start).session as VocabularySession;
  const draft = { ...selected, progress: { ...selected.progress, mode: "recall" as const }, draft: "reserve" };
  const saved = saveSession(start, draft);
  const edit = await prepareRevision(fixture, { ...sourceFiles,
    "train-station.md": sourceFiles["train-station.md"].replace("book in advance", "book in advance (verb)") });
  const accepted = acceptRevision(saved, edit, start.latest);
  expect(sessionSelection(accepted).session).toEqual(draft);
  const lesson = latestRevision(start).file.lessons[0];
  if (lesson.kind !== "vocabulary") throw Error("Expected vocabulary");
  const word = lesson.items[0];
  const progress = observe(draft.progress, word, "match", vocabularyEvidence(word, latestRevision(start)));
  const checked = saveSession(accepted, { ...draft, draft: "", progress });
  expect(sessionSelection(checked).revision.id).toBe(start.latest);
  expect((sessionSelection(checked).session as VocabularySession).progress.result).toBe("match");
  const moved = saveSession(checked, { ...draft, draft: "", progress: { ...progress, result: null } });
  expect(sessionSelection(moved).revision.id).toBe(edit.id);
  const incompatible = await prepareRevision({ ...fixture, lessons: [{ ...fixture.lessons[1], id: selected.lesson }] }, sourceFiles);
  expect(() => acceptRevision(saved, incompatible, start.latest)).toThrow(/new lesson ID/);
});

it("keeps a pending choice and its key through an edit and a private backup", async () => {
  const start = await fresh();
  const { session } = sessionSelection(start, "timing");
  if (session.kind !== "choice") throw Error("Expected multiple choice");
  const pending = { ...session, setting: 2, phase: "drill" as const, answer: "jiu", assisted: true };
  const edit = structuredClone(fixture);
  edit.lessons[2].questions![0].key = "cai";
  const next = await prepareRevision(edit, sourceFiles);
  const saved = acceptRevision(saveSession(start, pending), next, start.latest);
  const w = { ...blank(), fileCourses: [saved] };
  const restored = await readBackup((await exportBackup(w, async () => undefined)).blob);
  expect(sessionSelection(restored.workspace.fileCourses![0])).toMatchObject({
    session: pending, revision: { id: start.latest },
  });
  edit.lessons[2].questions![0].key = "missing";
  await expect(prepareRevision(edit, sourceFiles)).rejects.toThrow(/valid answer key/);
  edit.lessons[2].questions![0].key = "jiu";
  edit.lessons[3].model!.seed = 0;
  await expect(prepareRevision(edit, sourceFiles)).rejects.toThrow();
});

const asked = (revisionId: string, lesson: string, ...ids: string[]) => ids.map((id) => ({ revision: revisionId, question: id, answer: "x", assisted: false }));
type Q = { id: string; prompt: string; key: string; options: { id: string; label: string; rationale: string; setting?: 1 | -1 }[] };
const choice = (id: string) => fixture.lessons.find((l) => l.id === id)!.questions! as Q[];

it("labels a repeat across revisions as seen before and never independent", async () => {
  const start = await fresh();
  const [first] = (await prepareRevision(fixture, sourceFiles)).file.lessons.filter((l) => l.kind === "choice");
  if (first.kind !== "choice") throw Error("Expected multiple choice");
  const q = first.questions[0];
  const find = (rows: ReturnType<typeof asked>) => (a: (typeof rows)[number]) => attemptPrint(start.revisions, first.id, a);
  const helped = [{ revision: start.latest, question: q.id, answer: "jiu", assisted: true }];
  expect(recallOf([], q, false, find([]))).toEqual({ seen: 0, earlierAssisted: false, edited: false });
  expect(recallOf(helped, q, true, find(helped))).toEqual({ seen: 0, earlierAssisted: false, edited: false });
  const edit = structuredClone(fixture);
  edit.title = "Edited title";
  const next = await prepareRevision(edit, sourceFiles);
  const saved = acceptRevision(start, next, start.latest);
  const repeat = [...helped, { revision: next.id, question: q.id, answer: "jiu", assisted: false }];
  expect(recallOf(helped, q, false, find(helped))).toEqual({ seen: 1, earlierAssisted: true, edited: false });
  expect(recallOf(repeat, q, true, (a) => attemptPrint(saved.revisions, first.id, a))).toEqual({ seen: 1, earlierAssisted: true, edited: false });
  expect(recallOf(repeat, { ...q, id: "other", prompt: "Different words entirely" }, true, find(repeat)).seen).toBe(0);
});

it("does not let a new ID, reordered options or tidier punctuation make an answered question count as new evidence", async () => {
  const start = await fresh();
  const [original] = choice("tickets");
  const done = [{ revision: start.latest, question: original.id, answer: "keep", assisted: false }];
  const find = (a: (typeof done)[number]) => attemptPrint(start.revisions, "tickets", a);
  const clone = { ...original, id: "relabeled", prompt: original.prompt.toUpperCase().replace(/\.$/, ""),
    options: [...original.options].reverse().map((o) => ({ ...o, id: "n-" + o.id })), key: "n-" + original.key };
  expect(recallOf(done, clone, false, find).seen).toBe(1);
  expect(recallOf(done, { ...clone, prompt: clone.prompt.replace("SIX", "NINE") }, false, find).seen).toBe(0);
  expect(recallOf(done, choice("tickets")[1], false, find).seen).toBe(0);
  const edit = structuredClone(fixture);
  edit.lessons[3].questions!.push(structuredClone(clone) as never);
  await expect(prepareRevision(edit, sourceFiles)).rejects.toThrow(/repeats keep under a new ID/);
  const changed = structuredClone(fixture);
  changed.lessons[3].questions!.push({ ...structuredClone(clone), prompt: clone.prompt.replace("THREE OF SIX", "THREE OF NINE") } as never);
  await expect(prepareRevision(changed, sourceFiles)).resolves.toBeTruthy();
});

it("keeps a cosmetic edit under the same ID seen but treats a changed key or option set under the same ID as a new question", async () => {
  const start = await fresh();
  const [original] = choice("tickets");
  const done = [{ revision: start.latest, question: original.id, answer: original.key, assisted: false }];
  const find = (a: (typeof done)[number]) => attemptPrint(start.revisions, "tickets", a);
  const seen = (q: Q) => recallOf(done, q, false, find).seen;
  expect(seen({ ...original })).toBe(1);
  expect(seen({ ...original, prompt: original.prompt.toUpperCase() + "  " })).toBe(1);
  expect(seen({ ...original, options: [...original.options].reverse() })).toBe(1);
  expect(seen({ ...original, prompt: "Reworded stem for the same options and key." })).toBe(1);
  const other = original.options.find((o) => o.id !== original.key)!;
  expect(seen({ ...original, key: other.id })).toBe(0);
  expect(seen({ ...original, options: original.options.map((o) => (o.id === original.key ? { ...o, label: "3/6 × 2/4" } : o)) })).toBe(0);
  expect(seen({ ...original, options: original.options.filter((o) => o.id !== "mix") })).toBe(0);
  expect(recallOf(done, original, false, () => undefined).seen).toBe(1);
  const flagged = (q: Q) => recallOf(done, q, false, find).edited;
  expect(flagged({ ...original })).toBe(false);
  expect(flagged({ ...original, prompt: original.prompt.toUpperCase() })).toBe(false);
  expect(flagged({ ...original, prompt: "Reworded stem for the same options and key." })).toBe(true);
});

it("keeps seen-before labels and the shuffled order after an edit that renames the question and a private backup restore", async () => {
  const start = await fresh();
  const [original] = choice("tickets");
  const renamed = { ...original, id: "renamed", options: [...original.options].reverse().map((o) => ({ ...o, id: "r-" + o.id })), key: "r-" + original.key };
  const edit = structuredClone(fixture);
  edit.lessons[3].questions = [renamed as never, ...edit.lessons[3].questions!.slice(1)];
  const next = await prepareRevision(edit, sourceFiles);
  const { session } = sessionSelection(start, "tickets");
  if (session.kind !== "choice") throw Error("Expected multiple choice");
  const helped = [{ revision: start.latest, question: original.id, answer: original.key, assisted: true }];
  const saved = acceptRevision(saveSession(start, { ...session, attempts: helped, phase: "checked", answer: original.key, assisted: true, question: original.id }), next, start.latest);
  const restored = (await readBackup((await exportBackup({ ...blank(), fileCourses: [saved] }, async () => undefined)).blob)).workspace.fileCourses![0];
  const kept = (sessionSelection(restored, "tickets").session as typeof session).attempts;
  expect(kept).toEqual(helped);
  const seen = recallOf(kept, renamed as Q, false, (a) => attemptPrint(restored.revisions, "tickets", a));
  expect(seen).toEqual({ seen: 1, earlierAssisted: true, edited: false });
  const order = (n: number) => shuffledOptions(renamed.options, ["tickets", renamed.id, n].join("|")).map((o) => o.id);
  expect(order(seen.seen)).toEqual(order(1));
});

it("shows options in a stable order that depends on the question and how often it was seen", () => {
  const rows = ["a", "b", "c", "d"].map((id) => ({ id }));
  expect(shuffledOptions(rows, "x|q|0")).toEqual(shuffledOptions(rows, "x|q|0"));
  expect(shuffledOptions(rows, "x|q|0").map((r) => r.id).sort()).toEqual(["a", "b", "c", "d"]);
  const orders = new Set(Array.from({ length: 12 }, (_, n) => shuffledOptions(rows, "x|q|" + n).map((r) => r.id).join("")));
  expect(orders.size).toBeGreaterThan(3);
});

it("keeps the sample lessons answerable, with three or more options and a key that is not always in one place", () => {
  for (const id of ["timing", "tickets"]) {
    const qs = choice(id);
    expect(qs.length).toBeGreaterThanOrEqual(6);
    expect(qs.every((q) => q.options.length >= 3)).toBe(true);
    expect(new Set(qs.map((q) => q.options.findIndex((o) => o.id === q.key))).size).toBeGreaterThan(1);
  }
});

it("names the explored variation on the resume card so the learner knows which spot comes back", async () => {
  const start = await fresh();
  const at = (lesson: string, setting: number) => {
    const { session } = sessionSelection(start, lesson);
    if (session.kind !== "choice") throw Error("Expected multiple choice");
    return fileStudyResume([saveSession(start, { ...session, setting }, 5)]);
  };
  expect(at("timing", 1)?.place).toBe("Worked example · expecting 9:00");
  expect(at("timing", -2)?.place).toBe("Worked example · expecting 6:00");
  expect(at("tickets", 1)?.place).toBe("Worked example · ticket put back");
  expect(at("tickets", -1)?.place).toBe("Worked example · first ticket kept out");
});

it("describes a choice drill in progress by cases checked and the last result", async () => {
  const start = await fresh();
  const { session } = sessionSelection(start, "tickets");
  if (session.kind !== "choice") throw Error("Expected multiple choice");
  const [first, second] = choice("tickets");
  const at = (patch: Partial<typeof session>) => fileStudyResume([saveSession(start, { ...session, ...patch }, 5)])?.place;
  const hit = { revision: start.latest, question: first.id, answer: first.key, assisted: false };
  const miss = { revision: start.latest, question: second.id, answer: second.options.find((o) => o.id !== second.key)!.id, assisted: false };
  expect(at({ phase: "drill" })).toBe("Multiple choice");
  expect(at({ phase: "drill", attempts: [hit] })).toBe("Multiple choice · 1 of 6 cases checked · last answer correct");
  expect(at({ phase: "drill", attempts: [hit, miss], answer: miss.answer, question: second.id })).toBe("Choice saved · 2 of 6 cases checked · last answer missed");
  expect(at({ phase: "checked", attempts: [hit, hit] })).toBe("Answer feedback · 1 of 6 cases checked · last answer correct");
});

it("counts a renamed case but leaves a replacement under the same ID unchecked after restore", async () => {
  const start = await fresh();
  const { session } = sessionSelection(start, "tickets");
  if (session.kind !== "choice") throw Error("Expected multiple choice");
  const [one, two] = choice("tickets");
  const edit = structuredClone(fixture);
  const questions = edit.lessons[3].questions!;
  questions[0].options.find(o => o.id === one.key)!.label = "3/9 × 2/8";
  questions[1].id = "renamed";
  const revision = await prepareRevision(edit, sourceFiles);
  const accepted = acceptRevision(start, revision, start.latest);
  const resume = async (question: typeof one) => {
    const record = saveSession(accepted, { ...session, phase: "drill", revision: revision.id, question: one.id,
      attempts: [{ revision: start.latest, question: question.id, answer: question.key, assisted: true }] });
    const backup = await exportBackup({ ...blank(), fileCourses: [record] }, async () => undefined);
    return fileStudyResume((await readBackup(backup.blob)).workspace.fileCourses)?.place;
  };
  expect(await resume(one)).toBe("Multiple choice · 0 of 6 cases checked · last answer correct (assisted) on an earlier revision");
  expect(await resume(two)).toContain("1 of 6 cases checked");
});

it("keeps a comparison on its checked revision through a private backup without scoring another attempt", async () => {
  const start = await fresh();
  const { session } = sessionSelection(start, "tickets");
  if (session.kind !== "choice") throw Error("Expected multiple choice");
  const attempt = { revision: start.latest, question: "keep", answer: "put", assisted: false };
  const comparing = { ...session, answer: "put", phase: "checked" as const, comparisonRule: -1 as const, attempts: [attempt] };
  const record = saveSession(start, comparing);
  expect(validFileCourse(record)).toBe(true);
  expect(validFileCourse(saveSession(start, { ...comparing, phase: "drill" }))).toBe(false);
  const backup = await exportBackup({ ...blank(), fileCourses: [record] }, async () => undefined);
  const restored = (await readBackup(backup.blob)).workspace.fileCourses!;
  expect(sessionSelection(restored[0]).session).toEqual(comparing);
  expect(fileStudyResume(restored)?.place).toBe("Comparing draws · first ticket kept out · 1 of 6 cases checked · last answer missed");
});

it("keeps a renamed fraction product seen through spacing edits without changing historical backup validation", async () => {
  const start = await fresh();
  const [original] = choice("tickets");
  const attempt = { revision: start.latest, question: original.id, answer: original.key, assisted: true };
  const history = () => attemptPrint(start.revisions, "tickets", attempt);
  const edited = { ...original, id: "compact", options: original.options.map(o => ({ ...o, label: o.label.replaceAll(" × ", "×") })) };
  expect(recallOf([attempt], edited, false, history)).toEqual({ seen: 1, earlierAssisted: true, edited: false });
  const different = { ...edited, options: edited.options.map(o => ({ ...o, label: o.label.replace("2/5", "2/4") })) };
  expect(recallOf([attempt], different, false, history).seen).toBe(0);

  // Previously accepted courses could include both renderings. They must still restore.
  const older = structuredClone(fixture);
  older.lessons[3].questions!.push(edited as never);
  const course = fileCourse(await prepareRevision(older, sourceFiles));
  const backup = await exportBackup({ ...blank(), fileCourses: [course] }, async () => undefined);
  expect((await readBackup(backup.blob)).workspace.fileCourses).toEqual([course]);
});

it("keeps an explained product seen only for the same prompt, distinct products and key", async () => {
  const start = await fresh();
  const [q] = choice("tickets");
  const attempt = { revision: start.latest, question: q.id, answer: q.key, assisted: true };
  const history = () => attemptPrint(start.revisions, "tickets", attempt);
  const explained = { ...q, id: "with-reasons", options: q.options.map(o => ({
    ...o, label: o.label.replaceAll(" × ", "×") + " because " + o.rationale,
  })).reverse() };
  const recall = (item: Q) => recallOf([attempt], item, false, history);
  expect(recall(explained)).toEqual({ seen: 1, earlierAssisted: true, edited: false });
  expect(recall({ ...explained, id: q.id, prompt: "The bag now has seven tickets." }).seen).toBe(0);
  expect(recall({ ...explained, key: q.options.find(o => o.id !== q.key)!.id }).seen).toBe(0);
  const replace = (label: string) => ({ ...explained, options: explained.options.map((o, i) => i ? o : { ...o, label }) });
  expect(recall(replace("3/6 × 2/4 because the total changed")).seen).toBe(0);
  expect(recall(replace(q.options[0].label + " because a different reason applies")).seen).toBe(0);
  expect(recall(replace(q.options[2].label + " + 1 because another outcome counts")).seen).toBe(0);
});

it("distinguishes a familiar solution from completion of the expanded question", async () => {
  const start = await fresh();
  const [q] = choice("tickets");
  const first = { revision: start.latest, question: q.id, answer: q.key, assisted: true };
  const history = () => attemptPrint(start.revisions, "tickets", first);
  const extra = { id: "conditional", label: "2/5 because the first outcome is known", rationale: "Conditional only." };
  const expanded = { ...q, id: "extended", options: [extra, ...q.options].reverse() };
  const recall = (item: Q) => recallOf([first], item, false, history);
  expect(recall(expanded)).toMatchObject({ expanded: true, seen: 0, earlierAssisted: true });
  const tidy = { ...expanded, prompt: "  " + q.prompt.toUpperCase().replace(/\s+/g, "  ") + "!" };
  expect(recall(tidy)).toMatchObject({ expanded: true, seen: 0, earlierAssisted: true });
  const decimal = (value: string) => ({ ...q, prompt: "Use " + value + " as the multiplier." });
  expect(recallOf([first], { ...expanded, prompt: decimal("12").prompt }, false,
    () => choicePrint(decimal("1.2")))).toMatchObject({ seen: 0, earlierAssisted: false });

  expect(recall({ ...expanded, prompt: "What if the first ticket goes back?" }).expanded).toBeFalsy();
  expect(recall({ ...expanded, key: extra.id }).expanded).toBeFalsy();
  const duplicate = { ...extra, label: q.options[0].label + " because of a different rule" };
  expect(recall({ ...expanded, options: [...q.options, duplicate] }).expanded).toBeFalsy();
  expect(recallOf([first], expanded, true, history).expanded).toBeFalsy();
});

it("keeps earlier help separate from the number of times the expanded version was checked", () => {
  const [q] = choice("tickets");
  const extra = { id: "conditional", label: "2/5", rationale: "Given the first draw." };
  const expanded = { ...q, options: [...q.options, extra] };
  const helped = { question: q.id, answer: q.key, revision: "original", assisted: true };
  const repeat = { ...helped, revision: "expanded", assisted: false };
  const review = (original: Q) => recallOf([helped, repeat, repeat], expanded, true,
    a => choicePrint(a.revision === "original" ? original : expanded));
  expect(review(q)).toEqual({ seen: 1, earlierAssisted: true, edited: false });
  expect(review({ ...q, prompt: "A different bag" }).earlierAssisted).toBe(false);
  expect(review({ ...q, key: q.options.find(o => o.id !== q.key)!.id }).earlierAssisted).toBe(false);
});

it("keeps all seven authored timing cases tied to their own event and clock", async () => {
  const start = await fresh();
  const { lesson } = sessionSelection(start, "timing");
  if (lesson.kind !== "choice") throw Error("Expected timing lesson");
  const pairs = lesson.questions.map(timingPair);
  expect(pairs.map(p => [p?.prefix, p?.verb, p?.original])).toEqual([
    ["图书馆九点", "开门", "later"], ["火车七点", "到", "earlier"],
    ["梅八点", "到教室", "later"], ["他八点半", "到", "earlier"],
    ["商店十一点", "开门", "earlier"], ["飞机四点", "起飞", "earlier"],
    ["他十点", "到", "actual"],
  ]);
  const [q] = lesson.questions;
  expect(timingPair({ ...q, timing: undefined })).toBeUndefined();
  expect(timingPair({ ...q, prompt: q.prompt.replace("九点", "八点") })).toBeUndefined();
  const edit = structuredClone(fixture);
  const library = edit.lessons[2].questions![0];
  if (!("timing" in library)) throw Error("Missing library times");
  library.timing.earlier = "11:00";
  await expect(prepareRevision(edit, sourceFiles)).rejects.toThrow();
});

it("restores a timing comparison without changing the checked miss or adding help", async () => {
  const start = await fresh();
  const { session } = sessionSelection(start, "timing");
  if (session.kind !== "choice") throw Error("Expected timing lesson");
  const attempt = { revision: start.latest, question: "library", answer: "cai", assisted: false };
  const comparing = { ...session, answer: "cai", phase: "checked" as const, timingChoice: "later" as const, attempts: [attempt] };
  const record = saveSession(start, comparing);
  expect(validFileCourse(record)).toBe(true);
  expect(validFileCourse(saveSession(start, { ...comparing, phase: "drill" }))).toBe(false);
  const backup = await exportBackup({ ...blank(), fileCourses: [record] }, async () => undefined);
  const restored = (await readBackup(backup.blob)).workspace.fileCourses!;
  expect(sessionSelection(restored[0]).session).toEqual(comparing);
  expect(fileStudyResume(restored)?.place).toBe("Comparing times · expecting 10:00 · 1 of 7 cases checked · last answer missed");
});

it.each([["2.4", "24"], [".5", "5"], ["1:20", "120"], ["2,4", "24"]])(
  "keeps the old attempt but removes credit when %s becomes %s", async (before, after) => {
    const file = structuredClone(fixture);
    const q = file.lessons[3].questions![0];
    const answer = q.options.find(o => o.id === q.key)!;
    answer.label = before;
    const start = fileCourse(await prepareRevision(file, sourceFiles));
    const { session } = sessionSelection(start, "tickets");
    if (session.kind !== "choice") throw Error("Expected multiple choice");
    const attempt = { revision: start.latest, question: q.id, answer: q.key, assisted: false };
    const revise = async (label: string) => {
      answer.label = label;
      const revision = await prepareRevision(file, sourceFiles);
      const record = saveSession(acceptRevision(start, revision, start.latest), {
        ...session, revision: revision.id, phase: "drill", attempts: [attempt],
      });
      const backup = await exportBackup({ ...blank(), fileCourses: [record] }, async () => undefined);
      return fileStudyResume((await readBackup(backup.blob)).workspace.fileCourses)?.place;
    };
    expect(await revise(before + "!")).toContain("1 of 6 cases checked");
    expect(await revise(after)).toContain("0 of 6 cases checked · last answer correct on an earlier revision");
  });

it("does not read eleven as one and restores a legacy mismatched comparison to the checked miss", async () => {
  const edit = structuredClone(fixture);
  const shop = edit.lessons[2].questions!.find(q => q.id === "shop")!;
  if (!("timing" in shop)) throw Error("Missing shop times");
  shop.timing = { earlier: "12:00", actual: "13:00", later: "14:00" };
  const start = fileCourse(await prepareRevision(edit, sourceFiles));
  const { session, lesson } = sessionSelection(start, "timing");
  if (lesson.kind !== "choice" || session.kind !== "choice") throw Error("Expected timing");
  const question = lesson.questions.find(q => q.id === "shop")!;
  expect(timingPair(question)).toBeUndefined();
  expect(timingPair({ ...question, prompt: "商店一点___开门。" })?.prefix).toBe("商店一点");
  const attempt = { revision: start.latest, question: "shop", answer: "jiu", assisted: false };
  const legacy = saveSession(start, { ...session, ...attempt, phase: "checked", timingChoice: "later", attempts: [attempt] });
  expect(validFileCourse(legacy)).toBe(true);
  const archive = await exportBackup({ ...blank(), fileCourses: [legacy] }, async () => undefined);
  const records = (await readBackup(archive.blob)).workspace.fileCourses!;
  expect(records[0]).toEqual(legacy);
  const restored = sessionSelection(records[0]).session;
  expect(restored).toMatchObject({ ...attempt, phase: "checked", attempts: [attempt] });
  expect(restored).not.toHaveProperty("timingChoice", "later");
  expect(fileStudyResume(records)?.place).toBe("Answer feedback · 1 of 7 cases checked · last answer missed");
});

it("brings missed cases back first once every case has been checked", async () => {
  const start = await fresh();
  const { session, lesson } = sessionSelection(start, "tickets");
  if (session.kind !== "choice" || lesson.kind !== "choice") throw Error("Expected multiple choice");
  const questions = lesson.questions;
  const answered = (index: number, right: boolean) => ({ revision: start.latest, question: questions[index].id, assisted: false,
    answer: right ? questions[index].key : questions[index].options.find(o => o.id !== questions[index].key)!.id });
  const offer = (attempts: ReturnType<typeof answered>[]) => {
    const at = attempts.at(-1);
    return nextCase(lesson, { ...session, attempts, question: at?.question ?? session.question }, start.revisions);
  };
  const pass = questions.map((_, i) => answered(i, i !== 1 && i !== 3));
  expect(offer(pass.slice(0, 2))).toMatchObject({ kind: "fresh", question: { id: questions[2].id }, retry: 1 });
  expect(offer(pass)).toMatchObject({ kind: "retry", question: { id: questions[1].id }, retry: 2 });
  expect(offer([...pass, answered(1, false)])).toMatchObject({ kind: "retry", question: { id: questions[3].id } });
  expect(offer([...pass, answered(1, false), answered(3, true)])).toMatchObject({ question: { id: questions[1].id }, retry: 1 });
  // The only miss is on screen: something else comes first, never the same case twice running.
  const one = questions.map((_, i) => answered(i, i !== questions.length - 1));
  expect(offer(one)).toMatchObject({ kind: "repeat", question: { id: questions[0].id }, retry: 1 });
});

it("applies an accepted edit as soon as no question is open, keeping history and setting", async () => {
  const start = await fresh();
  const { session } = sessionSelection(start, "tickets");
  if (session.kind !== "choice") throw Error("Expected multiple choice");
  const attempts = [{ revision: start.latest, question: "keep", answer: "put", assisted: false }];
  const idle = { ...session, setting: 1, trial: 26, question: "keep", attempts };
  const edit = structuredClone(fixture);
  edit.lessons[3].title = "Draw two, edited";
  const next = await prepareRevision(edit, sourceFiles);
  const after = (saved: typeof idle | (Omit<typeof idle, "phase"> & { phase: "drill" | "checked"; answer?: string })) =>
    sessionSelection(acceptRevision(saveSession(start, saved), next, start.latest), "tickets");
  expect(after(idle)).toMatchObject({ revision: { id: next.id }, session: { revision: next.id, setting: 1, trial: 26, question: "keep", attempts } });
  for (const open of [{ ...idle, phase: "drill" as const }, { ...idle, phase: "checked" as const, answer: "put" }, { ...idle, assisted: true }]) {
    expect(after(open)).toMatchObject({ revision: { id: start.latest }, session: open });
  }
});
