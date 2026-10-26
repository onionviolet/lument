// Parser for the text export blocks inside the Anki capture doc. Reads ONLY the markdown file,
// never an Anki collection. Selects notes tagged `future-itembank`.
import { stripHtml, VIRGINIA_RE } from "./common.mjs";

export function parseAnkiSuspended(text, tag = "future-itembank") {
  const out = [];
  let notetype = "Basic";
  let n = 0;
  for (const line of text.split(/\r?\n/)) {
    const nt = /^#notetype:\s*(\w+)/.exec(line);
    if (nt) {
      notetype = nt[1];
      continue;
    }
    if (line.startsWith("#") || !line.includes("\t")) continue;
    const cols = line.split("\t");
    if (cols.length < 3) continue;
    const tags = cols[cols.length - 1].trim().split(/\s+/).filter(Boolean);
    if (!tags.includes(tag)) continue;
    n++;
    let prompt;
    let answer;
    if (notetype === "Cloze") {
      const answers = [];
      prompt = stripHtml(cols[0]).replace(/\{\{c\d+::(.*?)(?:::[^}]*)?\}\}/g, (_, a) => {
        answers.push(a);
        return "_____";
      });
      answer = answers.join("; ") + (cols[1] && stripHtml(cols[1]) ? "\n" + stripHtml(cols[1]) : "");
    } else {
      prompt = stripHtml(cols[0]);
      answer = stripHtml(cols[1]);
    }
    out.push({
      label: `Anki ${notetype} #${n}`,
      prompt,
      modelAnswer: answer,
      pages: "",
      tags: tags.filter((t) => t !== tag),
      virginiaFlag: VIRGINIA_RE.test(prompt + " " + answer),
    });
  }
  return out;
}
