// Parser for constructed-response chapter stems:
//   **Block A. title (pp 86-95), default `[R]`**
//   **Q1.** **`[R]`** prompt
//   *pp 86-88. note*
//   **A1:** model answer ... (until next Q / Block / rule)
import { cleanMd, parsePages, VIRGINIA_RE } from "./common.mjs";

export function parseStems(text, chapterTag) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let block = { pages: "", tag: "" };
  let cur = null;
  const close = () => {
    if (cur) out.push(cur);
    cur = null;
  };
  let inAnswer = false;
  for (const line of lines) {
    const b = /^\*\*Block\s+([A-Z])\.\s*(.*?)\*\*\s*$/.exec(line);
    if (b) {
      close();
      inAnswer = false;
      const def = /default\s+`?\[([A-Z])\]`?/.exec(b[2]);
      block = { pages: parsePages(b[2]) ?? "", tag: def ? def[1] : "" };
      continue;
    }
    const q = /^\*\*(Q\d+[a-z]?)\.\*\*\s*(?:\*\*`\[([A-Z])\]`\*\*\s*)?(.*)$/.exec(line);
    if (q) {
      close();
      inAnswer = false;
      cur = {
        label: q[1],
        tag: q[2] ?? block.tag,
        prompt: q[3].trim(),
        pages: "",
        answer: "",
        blockPages: block.pages,
      };
      continue;
    }
    if (!cur) continue;
    if (/^---\s*$/.test(line) || /^#{1,6}\s/.test(line)) {
      close();
      inAnswer = false;
      continue;
    }
    const a = /^\*\*A\d+:\*\*\s*(.*)$/.exec(line);
    if (a) {
      inAnswer = true;
      cur.answer += (cur.answer ? "\n" : "") + a[1];
      continue;
    }
    if (inAnswer) {
      cur.answer += "\n" + line;
      continue;
    }
    const t = line.trim();
    if (!t) continue;
    if (/^\*pp?\.?\s*\d/.test(t) && !cur.pages) {
      cur.pages = parsePages(t.replace(/^\*/, "")) ?? "";
      continue;
    }
    if (!cur.pages && !cur.answer && !/^\*/.test(t)) cur.prompt += " " + t;
  }
  close();
  return out.map((x) => ({
    label: x.label,
    prompt: cleanMd(x.prompt),
    modelAnswer: x.answer.replace(/\n{3,}/g, "\n\n").trim(),
    pages: x.pages || x.blockPages,
    tags: [chapterTag, x.tag].filter(Boolean),
    virginiaFlag: VIRGINIA_RE.test(x.prompt + " " + x.answer),
  }));
}
