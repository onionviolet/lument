// A practice note in, a study guide out: trace code, predict output, or write an
// answer and compare. The guide engine already grades, records and revises these,
// so this only reads Markdown. Nothing is ever run.
//
//   ## Title of the item
//   The question.
//   ```python          (the code, optional for a written answer)
//   ```
//   | Step | i | total |     a trace: every cell after the first is predicted
//   ### Output              or what the code prints, in a fence
//   ### Answer              or a model answer to compare with, plus "### Check" bullets
//   ### Why                 optional explanation, one step per paragraph
import { contentHash } from "./guide";
import type { SheetQuestion, StudySheet } from "../studio/core/study-sheet";

const fence = /^ {0,3}```(\w*)[^\n]*\n([\s\S]*?)\n {0,3}```/m;

function split(text: string, level: number) {
  const parts: { title: string; body: string }[] = [{ title: "", body: "" }];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^ {0,3}```/.test(line)) fenced = !fenced;
    const heading = !fenced && new RegExp(`^#{${level}}\\s+(.+?)\\s*$`).exec(line);
    if (heading) parts.push({ title: heading[1], body: "" });
    else parts[parts.length - 1].body += line + "\n";
  }
  return parts;
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());

export function noteSheet(fileName: string, text: string): StudySheet {
  const title = /^#\s+(.+?)\s*$/m.exec(text)?.[1] ?? fileName.replace(/\.(md|markdown)$/i, "");
  const questions: SheetQuestion[] = [];
  const seen = new Set<string>();
  for (const item of split(text, 2).slice(1)) {
    const fail = (why: string) => new Error(`"${item.title}": ${why}`);
    const [main, ...subs] = split(item.body, 3);
    const part = (name: RegExp) => subs.find(sub => name.test(sub.title))?.body.trim();
    const code = fence.exec(main.body);
    let prompt = main.body.replace(fence, "");
    const rows = prompt.split("\n").filter(line => /^\s*\|.*\|\s*$/.test(line));
    prompt = prompt.split("\n").filter(line => !rows.includes(line)).join("\n").trim();
    const [output, answer, why] = [part(/^output/i), part(/^answer/i), part(/^why/i)];
    const kinds = [rows.length > 0, output !== undefined, answer !== undefined].filter(Boolean).length;
    if (kinds !== 1) throw fail("give exactly one of a trace table, ### Output or ### Answer.");
    if ((rows.length || output !== undefined) && !code) throw fail("put the code in a ``` fence above the table or output.");
    // The id is shown beside the item, so it is made from the heading.
    const id = item.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "i-" + contentHash(item.title);
    if (seen.has(id)) throw fail("two items share this heading. Make each heading different.");
    seen.add(id);
    const steps = why ? why.split(/\n\s*\n/).map(step => step.trim()).filter(Boolean) : [];
    const question: SheetQuestion = {
      id, style: "note", prompt: prompt || item.title,
      ref: { label: fileName.slice(0, 80), locator: item.title.slice(0, 80) },
      steps: steps.length ? steps : ["Compare your answer with the key line by line."],
      teach: steps[0]?.slice(0, 4000) || "Work it out before you reveal it.",
    };
    if (code) question.code = { language: code[1] || "text", text: code[2] };
    if (rows.length) {
      const [head, ...body] = rows.filter(line => !/^\s*\|[\s:|-]+\|\s*$/.test(line)).map(cells);
      if (!body.length) throw fail("the trace table has no rows.");
      // One step per row, so the next state can be revealed on its own after a guess.
      question.steps = [...body.map(row => `${head[0]} ${row[0]}: ` +
        row.slice(1).map((cell, i) => `${head[i + 1]} = ${cell}`).join(", ")), ...steps];
      question.table = { head, trace: true, key: "printed",
        rows: body.map(row => row.map((cell, column) => column && cell ? { ask: cell } : cell)) };
    } else if (output !== undefined) {
      question.predict = { expected: fence.exec(output)?.[2] ?? output, key: "printed" };
    } else {
      const checklist = (part(/^check/i) ?? "").split("\n").map(line => line.replace(/^\s*[-*]\s+/, "").trim()).filter(Boolean);
      question.modelAnswer = { text: fence.exec(answer!)?.[2] ?? answer!,
        checklist: checklist.length ? checklist.slice(0, 8) : ["My answer does what the model answer does"] };
    }
    questions.push(question);
  }
  if (!questions.length) throw new Error("Start each item with a ## heading.");
  return {
    schema: "lumen-study-sheet-2", // Name and title together, so two different "week1.md" notes stay apart.
    id: "note-" + contentHash(fileName.normalize("NFC").toLowerCase() + "\n" + title),
    title: title.slice(0, 300), source: { label: fileName.slice(0, 200), file: fileName.slice(0, 200) },
    styles: [{ id: "note", name: "Practice", lesson: {
      idea: "Answer before you look.", spot: "Code to trace, output to predict or an answer to write.",
      move: "Work it on paper or in the box, then compare.", why: "Exams ask you to produce it.",
      trap: "Reading an answer feels like knowing it." } }],
    questions,
  };
}
