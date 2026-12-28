import { NOT_WRITTEN, STUDY_SHEET_SCHEMA_V2, type CheckSpec, type SheetQuestion, type SheetStyle, type StudySheet } from "./study-sheet";
import { polynomialCoefficients } from "./polynomial";
import type { DocumentExtraction } from "./model";
import { readingOf } from "./pdf-text";

// A study guide from an ordinary review sheet: numbered questions, with headings, worked steps and answers where they were
// written. Nothing is made up. A question with no answer in the text has none in the guide, and work that is handed in is
// shown for its place only, like in any other guide.

const START = /^ {0,3}(?:[-*] )?\**(?:(?:question|problem|exercise|q)\s*)?(\d{1,3}[a-z]?)\s*[.):]\**\s+(.*)$/i;
/** "Question 3" on a line of its own, with the question under it. */
const NAMED = /^ {0,3}\**(?:question|problem|exercise)\s+(\d{1,3}[a-z]?)\**\s*[.:]?\**\s*$/i;
const ANSWER = /^\s*[-*]?\s*\**(?:answer|ans|key)\**\s*[:.]\**\s*(.*)$/i;
const STEPS = /^\s*[-*]?\s*\**(?:steps?|solution|worked|explanation|why|work)\**\s*[:.]\**\s*(.*)$/i;
const KEYS = /^\W*(?:answers?|answer key|key|solutions?)\W*(?:\W(.*))?$/i;
const HANDED_IN = /\((?=[^)]*\b(?:collected|graded|turn(?:ed)? in|hand(?:ed)? in|for a grade)\b)[^)]*\)|^\s*\[(?:collected|graded)\]/i;
const NUMBER = /^[-+−]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?$/;
const MOST = 200;

interface Draft { label: string; section: number; prompt: string[]; steps: string[]; answer?: string; into: "prompt" | "steps" | "answer"; /** Steps written as 1, 2, 3 under "Solution:". */ counted?: number }
const slug = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const clean = (t: string) => t.replace(/\s+/g, " ").trim();
const clip = (t: string, most: number) => (t.length > most ? t.slice(0, most - 1).trimEnd() + "…" : t);
const bare = (t: string) => clean(t.replace(/^\$+|\$+$/g, "").replace(/^\*+|\*+$/g, "").replace(/\.$/, ""));

/** A reading's words the way they were typed. A PDF's come without the lines printed on every page, and without the marks that keep them from being read as Markdown. */
export const wordsAsTyped = (r: { text: string; extraction?: DocumentExtraction }) => { const text = readingOf(r); return text === r.text ? text : text.replace(/\\([\\`*_[\]<$~#>+.)-])/g, "$1"); };

/** How an answer can be checked, or nothing when it is too long to compare word for word. */
export function checkFor(answer: string): CheckSpec | undefined {
  const text = bare(answer);
  if (!text) return undefined;
  if (NUMBER.test(text) && /\d/.test(text)) return { kind: "numeric", answer: Number(text.replace(/,/g, "").replace("−", "-")), key: "printed" };
  if (/x/.test(text) && /^[\dx+\-−^*×·() ]+$/.test(text) && polynomialCoefficients(text)) return { kind: "expression", answer: text, key: "printed" };
  if (text.length > 60 || text.split(" ").length > 8) return undefined;
  const accepted = [...new Set([text, ...text.split(/\s+or\s+|\s*\|\s*/i).map(clean)])].filter(Boolean);
  return { kind: "text", accepted, key: "printed" };
}

/** Throws with words for the learner when there is no guide in the text. */
export function guideFromText(text: string, from: { name: string; id?: string; title?: string }): StudySheet {
  // An AI often wraps its whole answer in a code block.
  const inner = text.replace(/\r\n?/g, "\n").trim().match(/^(```|~~~)(?:markdown|md|text)?\n([\s\S]*)\n\1$/);
  const lines = (inner && !inner[2].includes(inner[1]) ? inner[2] : text.replace(/\r\n?/g, "\n")).split("\n"), sections: { name: string; about: string[] }[] = [{ name: "", about: [] }], keys = new Map<string, string>();
  let drafts: Draft[] = [], title = "", now: Draft | undefined, inKeys = false, lastKey = "", fenced = false;
  // "2) 4   3) 18" is two answers on one line. The answers' own numbers must be ones that were asked.
  const readKeys = (line: string) => {
    const asked = new Set(drafts.map((d) => d.label.toLowerCase())), marks = [...line.matchAll(/(?:^|[\s;,])\**(\d{1,3}[a-z]?)\s*[.):]\**\s+/gi)].filter((m) => asked.has(m[1].toLowerCase()));
    if (!marks.length) { if (lastKey && clean(line)) keys.set(lastKey, clean(keys.get(lastKey) + " " + line)); return; }
    marks.forEach((m, i) => { lastKey = m[1].toLowerCase(); keys.set(lastKey, clean(line.slice(m.index! + m[0].length, marks[i + 1]?.index)).replace(/[;,]$/, "")); });
  };
  // "### 3. Find x" is a question, also with question 4 on the next line. "## 3. Integrals" with its own questions under it is a part.
  const isPart = (name: string, next: string) => {
    const under = next.match(START), number = name.match(START)![1];
    return !!under && !/\?\W*$/.test(name) && (parseInt(under[1]) !== parseInt(number) + 1 || drafts.some((d) => d.label === number));
  };
  for (const [i, whole] of lines.entries()) {
    if (/^\s*(```|~~~)/.test(whole)) fenced = !fenced;
    const heading = !fenced && whole.match(/^(#{1,6})\s+(.*?)\s*#*$/), name = heading ? clean(heading[2].replace(/\*/g, "")) : "";
    const asked = !!heading && (NAMED.test(name) || (START.test(name) && (inKeys || !isPart(name, lines.slice(i + 1).find((l) => clean(l)) ?? "")))), line = asked ? name : whole;
    if (heading && !asked) {
      now = undefined; inKeys = KEYS.test(name);
      if (inKeys) continue;
      if (heading[1].length === 1 && !title && !drafts.length) { title = name; continue; }
      sections.push({ name, about: [] }); continue;
    }
    const keyLine = !fenced && drafts.length > 0 && !line.match(START) && !(now && ANSWER.test(line) && !/\d\s*[.)]\s/.test(line.replace(ANSWER, "$1"))) && line.match(KEYS);
    if (keyLine && /answers|key|solutions/i.test(line)) { inKeys = true; now = undefined; readKeys(line.replace(/^\W*(?:answers?|answer key|key|solutions?)\W*/i, "")); continue; }
    if (inKeys) { readKeys(line); continue; }
    const start = !fenced && (line.match(START) ?? line.match(NAMED));
    if (start && !asked && now?.into === "steps" && now.counted !== undefined && start[1] === String(now.counted + 1)) { now.counted++; now.steps.push(clean(start[2] ?? "")); continue; }
    if (start && (start[2] === undefined || clean(start[2]))) {
      now = { label: start[1], section: sections.length - 1, prompt: start[2] ? [start[2].trim()] : [], steps: [], into: "prompt" }; drafts.push(now); continue;
    }
    if (!now) { if (clean(line)) sections.at(-1)!.about.push(clean(line)); continue; }
    const answer = !fenced && line.match(ANSWER), steps = !fenced && !answer && line.match(STEPS);
    if (answer) { now.answer = clean(answer[1]); now.into = "answer"; }
    else if (steps) { now.into = "steps"; now.counted = 0; if (clean(steps[1])) now.steps.push(clean(steps[1])); }
    else if (!clean(line)) { if (now.into === "answer") now.into = "steps"; }
    else {
      const item = !fenced && line.match(/^\s*(?:[-*•]|\d{1,2}[.)])\s+(.*)$/);
      // Lines "a) ..." are part of the question. A bullet under it is a step.
      if (item && now.prompt.length) { now.steps.push(clean(item[1])); now.into = "steps"; }
      else if (now.into === "prompt") now.prompt.push(line.trim());
      else if (now.into === "answer") now.answer = clean(now.answer + " " + line);
      else if (now.steps.length && /^\s/.test(line)) now.steps.push(clean(now.steps.pop()! + " " + line));
      else now.steps.push(clean(line));
    }
  }
  drafts = drafts.filter((d) => d.prompt.length);
  if (!drafts.length) throw new Error("No numbered questions found. Start each question on its own line with a number, like “1. What is a derivative?”.");
  if (drafts.length > MOST) throw new Error(`That has ${drafts.length} numbered questions. A guide holds up to ${MOST}, so split it into parts.`);
  title = clip(title || clean(from.title ?? "") || from.name.replace(/\.[a-z0-9]+$/i, ""), 300);

  const count = (label: string) => drafts.filter((d) => d.label.toLowerCase() === label.toLowerCase()).length, seen = new Map<string, number>(), used = [...new Set(drafts.map((d) => d.section))];
  const questions = drafts.map((d): SheetQuestion => {
    const n = (seen.get(d.label.toLowerCase()) ?? 0) + 1; seen.set(d.label.toLowerCase(), n);
    const id = "Q" + d.label + (n > 1 ? "." + n : ""), base = { id, style: "s" + d.section, prompt: clip(d.prompt.join("\n").trim(), 4000), ref: { label: d.label } };
    if (HANDED_IN.test(base.prompt)) return { ...base, steps: [], teach: "", collected: true };
    // A key at the end belongs to a number. When two sections both have a question 1, it can't be told which one is meant.
    const answer = d.answer || (count(d.label) === 1 ? keys.get(d.label.toLowerCase()) : undefined), check = answer ? checkFor(answer) : undefined;
    // When the answer is one of the bullets, the bullets are what there is to choose from.
    const same = (t: string) => bare(t).toLowerCase() === bare(answer ?? "").toLowerCase();
    if (answer && d.steps.length > 1 && d.steps.some(same)) return { ...base, prompt: clip([base.prompt, ...d.steps.map((s) => "• " + s)].join("\n"), 4000), steps: [clip("Answer: " + answer, 8000)], teach: NOT_WRITTEN, ...(check ? { check } : {}) };
    const steps = [...d.steps.map((s) => clip(s, 8000)), ...(answer && (!check || !d.steps.length) ? [clip("Answer: " + answer, 8000)] : [])];
    return { ...base, steps: steps.length ? steps : [NOT_WRITTEN], teach: NOT_WRITTEN, ...(check ? { check } : {}) };
  });
  const styles = used.map((i): SheetStyle => ({ id: "s" + i, name: clip(sections[i].name || (used.length > 1 ? "Questions" : title), 200),
    lesson: { idea: clip(sections[i].about.join(" "), 4000) || NOT_WRITTEN, spot: NOT_WRITTEN, move: NOT_WRITTEN, why: NOT_WRITTEN, trap: NOT_WRITTEN } }));
  return { schema: STUDY_SHEET_SCHEMA_V2, id: from.id ?? `text-${slug(title) || "guide"}-${slug(from.name) || "pasted"}`.slice(0, 120), title,
    source: { label: clip(from.title || title, 200), note: "Made from the text as written. Lumen added no answers of its own.", file: clip(from.name, 200) }, styles, questions };
}

/** "9 questions in 2 parts, 1 with an answer to check against, 1 to hand in" */
export function guideSummary(sheet: StudySheet) {
  const many = (n: number, one: string) => `${n} ${n === 1 ? one : one + "s"}`, checked = sheet.questions.filter((q) => q.check || q.table).length, handIn = sheet.questions.filter((q) => q.collected).length;
  const steps = sheet.questions.filter((q) => q.steps.some((s) => s !== NOT_WRITTEN && !s.startsWith("Answer: "))).length;
  return [many(sheet.questions.length, "question") + (sheet.styles.length > 1 ? ` in ${sheet.styles.length} parts` : ""), `${checked || "none"} with an answer to check`, `${steps || "none"} with worked steps`, handIn ? `${handIn} to hand in, left unsolved` : ""].filter(Boolean).join(", ");
}

export const GUIDE_EXAMPLE = `# Unit 4 review

## Remainders
The remainder is what is left after dividing.

1. Find 3^100 mod 7.
   - 3^6 leaves 1, so only the remainder of 100 divided by 6 matters
   - 100 = 6 · 16 + 4, and 3^4 = 81
   - 81 leaves 4
   Answer: 4

2. (collected) Prove that the sum of two odd numbers is even.`;

/** For any AI, in Lumen or not: what to paste along with a review sheet to get one back that this page can read. */
export const GUIDE_PROMPT = `Turn the review sheet or notes I give you into a study guide I can practice from. Write plain Markdown in exactly this shape and nothing else:

${GUIDE_EXAMPLE}

Rules:
- One "#" title, a "##" heading for each kind of question, and one or two plain sentences under it about the idea.
- Number every question and keep the numbers my sheet uses.
- Under each question, one bullet for each step, in simple words, then a line that starts with "Answer:".
- Keep the answer short enough to type: a number, a word or a formula. Leave the line out when there isn't one right answer.
- If a question is something I hand in for a grade, write (collected) after its number and don't solve it.
- Check each answer by working it out a second way. If you are not sure, leave the "Answer:" line out and say so in a bullet.`;
