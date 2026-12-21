import { expect, it } from "vitest";
import { acceptRevision, fileCourse, latestRevision, nextCase, prepareRevision, saveSession, sessionSelection, vocabularyEvidence, type ChoiceSession, type VocabularySession } from "./course-file";
import { matchesMeaning, observe, tally } from "./lesson";
import { noteCourse } from "./note-lesson";

const note = `# Lesson 0 The station

*Type: study aid.*

## 课文

我昨天{{预订|yù dìng|to book; to order}}了两张票。火车八点{{出发|chū fā|set out}}。

我们在{{车站|chē zhàn|(train) station}}见面。

## 填空

- 我昨天[[预订]]了两张票。 | 出发, 车站
- 火车八点[[出发]]。 | 预订，车站
`;
const load = async (text = note, name = "第0课_车站.md") => {
  const built = await noteCourse(name, text);
  return prepareRevision(built.file, built.sources);
};

it("turns one marked note into words, blanks and a citable passage", async () => {
  const revision = await load();
  const [words, blanks] = revision.file.lessons;
  if (words.kind !== "vocabulary" || blanks.kind !== "choice") throw Error("Expected words and blanks");
  expect(words.items.map(item => item.hanzi)).toEqual(["预订", "出发", "车站"]);
  expect(words.items[0].example).toBe("我昨天预订了两张票。");
  expect(matchesMeaning(words.items[0], "to order.")).toBe(true);
  expect(matchesMeaning(words.items[2], "station")).toBe(true);
  expect(blanks.questions.map(q => q.prompt)).toEqual(["我昨天___了两张票。", "火车八点___。"]);
  expect(blanks.questions.map(q => q.options.find(o => o.id === q.key)!.label)).toEqual(["预订", "出发"]);
  const source = Object.values(revision.sources)[0];
  expect(source).not.toContain("{{");
  expect(source).not.toContain("study aid");
  expect((await load()).id).toBe(revision.id);
});

it("keeps recall history when a paragraph is added elsewhere in the note", async () => {
  const start = fileCourse(await load(), 1);
  const { lesson, session, revision } = sessionSelection(start);
  if (lesson.kind !== "vocabulary") throw Error("Expected words");
  const checked = saveSession(start, { ...session as VocabularySession,
    progress: observe((session as VocabularySession).progress, lesson.items[0], "miss", vocabularyEvidence(lesson.items[0], revision)) });
  const next = await load(note.replace("## 课文\n", "## 课文\n\n天气很好。\n"));
  const accepted = acceptRevision(checked, next, checked.latest);
  const after = sessionSelection(accepted);
  if (after.lesson.kind !== "vocabulary") throw Error("Expected words");
  expect(latestRevision(accepted).id).toBe(next.id);
  expect(tally(after.lesson, (after.session as VocabularySession).progress,
    item => vocabularyEvidence(item, after.revision))).toMatchObject({ attempted: 1, matched: 0 });
});

it("opens a note without blanks, splits long word lists and names what is wrong", async () => {
  const list = Array.from({ length: 90 }, (_, i) => `{{词${i}|cí|word ${i}}}`).join("、");
  const big = await load(`# Words\n\n${list}\n`);
  expect(big.file.lessons.map(l => l.kind === "vocabulary" && l.items.length)).toEqual([80, 10]);
  await expect(noteCourse("plain.md", "# Plain\n\nNo marks.")).rejects.toThrow(/no \{\{word/);
  await expect(noteCourse("a.md", note.replace("| 出发, 车站", "| 飞机"))).rejects.toThrow(/Mark "飞机"/);
  await expect(noteCourse("a.md", note.replace("| 出发, 车站", ""))).rejects.toThrow(/Write each blank/);
});

it("keeps history for the other words when a word joins a one-paragraph list", async () => {
  const list = "# W\n\n## List\n\n{{甲|jiǎ|one}}、{{乙|yǐ|two}}\n";
  const start = await load(list, "w.md");
  const next = await load(list.replace("{{乙|yǐ|two}}", "{{乙|yǐ|two}}、{{丙|bǐng|three}}"), "w.md");
  const [before, after] = [start, next].map(revision => revision.file.lessons[0]);
  if (before.kind !== "vocabulary" || after.kind !== "vocabulary") throw Error("Expected words");
  expect(before.items.map(item => vocabularyEvidence(item, start)))
    .toEqual(after.items.slice(0, 2).map(item => vocabularyEvidence(item, next)));
});

it("finishes an open blank on its old sentence and drops an edited miss from the retries", async () => {
  const start = fileCourse(await load(), 1);
  const open = sessionSelection(start, "blanks").session as ChoiceSession;
  const edited = await load(note.replace("- 我昨天[[预订]]了两张票。", "- 今天我[[预订]]了两张票。"));
  const accepted = acceptRevision(saveSession(start, { ...open, phase: "drill" }), edited, start.latest);
  const pinned = sessionSelection(accepted, "blanks");
  if (pinned.lesson.kind !== "choice") throw Error("Expected blanks");
  expect(pinned.revision.id).toBe(start.latest);
  expect(pinned.lesson.questions.find(q => q.id === open.question)).toBeDefined();

  const old = latestRevision(start).file.lessons[1];
  const fresh = edited.file.lessons[1];
  if (old.kind !== "choice" || fresh.kind !== "choice") throw Error("Expected blanks");
  const gone = old.questions[0];
  const miss = { revision: start.latest, question: gone.id, answer: gone.options.find(o => o.id !== gone.key)!.id, assisted: false };
  const session: ChoiceSession = { ...open, phase: "checked", question: gone.id, answer: miss.answer, attempts: [miss] };
  const next = nextCase(fresh, session, [latestRevision(start), edited])!;
  expect(fresh.questions.map(q => q.id)).toContain(next.question.id);
  expect(next.retry).toBe(0);
  expect(next.kind).toBe("fresh");
});
