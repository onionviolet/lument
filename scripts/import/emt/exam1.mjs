// Parser for the prose-layout exam ("**A1.** (Multiple choice) stem", lettered options,
// then a separate answer key section: "**A1. B.** explanation").
import { cleanMd, domainFromHeading, letterIndex } from "./common.mjs";

const HEAD_RE = /^\*\*([A-Z])(\d+)\.\*\*\s*\(([^)]+)\)\s*(.*)$/;
const SECTION_RE = /^##\s+Section\s+([A-Z])\s*:\s*(.+?)\s*(?:\((\d+)\s+items?\))?\s*$/;

export function formatOfLabel(s) {
  const t = s.toLowerCase();
  if (t.startsWith("multiple choice")) return "mc";
  if (t.startsWith("multiple response")) return "mr";
  if (t.startsWith("options table")) return "table";
  if (t.startsWith("build list")) return "build";
  if (t.startsWith("drag")) return "dnd";
  return "unknown";
}

const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

export function parseExamProse(text) {
  const lines = text.split(/\r?\n/);
  const keyStart = lines.findIndex((l) => /^#\s+.*answer key/i.test(l));
  const itemLines = keyStart >= 0 ? lines.slice(0, keyStart) : lines;
  const keyLines = keyStart >= 0 ? lines.slice(keyStart) : [];
  const sections = {};
  const items = [];
  let section = null;
  let cur = null;
  const close = () => {
    if (cur) items.push(cur);
    cur = null;
  };
  for (const line of itemLines) {
    const sm = SECTION_RE.exec(line);
    if (sm) {
      close();
      section = { letter: sm[1], heading: sm[2], note: "", chapters: [], domain: domainFromHeading(sm[2]) };
      sections[sm[1]] = section;
      continue;
    }
    if (/^#{1,6}\s/.test(line) && !SECTION_RE.test(line)) {
      close();
      if (/^#\s/.test(line)) section = null;
      continue;
    }
    if (section && !cur && /^\*[^*].*\*$/.test(line.trim())) {
      section.note += line.trim() + " ";
      continue;
    }
    const hm = HEAD_RE.exec(line);
    if (hm) {
      close();
      const sel = /select\s+(\w+)/i.exec(hm[3]);
      cur = {
        label: hm[1] + hm[2],
        section: hm[1],
        n: Number(hm[2]),
        format: formatOfLabel(hm[3]),
        select: sel ? (WORDNUM[sel[1].toLowerCase()] ?? Number(sel[1]) ?? undefined) : undefined,
        prompt: hm[4].trim(),
        options: [],
        rows: [],
        columns: [],
        categories: [],
        started: false,
      };
      continue;
    }
    if (!cur) continue;
    if (/^---\s*$/.test(line)) {
      close();
      continue;
    }
    const t = line.trim();
    if (!t) {
      if (cur.prompt) cur.started = true;
      continue;
    }
    let m;
    if ((m = /^([A-F])\.\s+(.+)$/.exec(t))) {
      cur.options.push({ label: m[1], text: cleanMd(m[2]) });
    } else if ((m = /^\*Categories:\s*(.+?)\*$/i.exec(t))) {
      cur.categories = m[1].split(/\s+\/\s+/).map((x) => cleanMd(x));
    } else if (t.startsWith("|")) {
      const cells = t.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      if (/^[-: ]+$/.test(cells.join("").replace(/\|/g, ""))) continue;
      if (!cur.columns.length) cur.columns = cells.slice(1).map(cleanMd);
      else cur.rows.push({ text: cleanMd(cells[0]) });
    } else if ((m = /^(\d+)\.\s+(.+)$/.exec(t)) && cur.format === "dnd") {
      cur.rows.push({ text: cleanMd(m[2]) });
    } else if (!cur.started && !cur.options.length && !cur.rows.length) {
      cur.prompt += " " + t;
    }
  }
  close();
  for (const s of Object.values(sections)) {
    const m = /Chapter source:\s*(.*)$/i.exec(s.note);
    if (m) {
      const main = m[1].split(/\.\s+[A-Z]/)[0].split(/\bwith\b/i)[0];
      s.chapters = (main.match(/\d+/g) ?? []).map(Number);
    }
    s.note = s.note.trim();
  }
  for (const it of items) it.prompt = cleanMd(it.prompt);

  // Answer key entries.
  const keys = {};
  let k = null;
  for (const line of keyLines) {
    const m = /^\*\*([A-Z]\d+)\.(?:\s*([^*]*?)\.)?\*\*\s*(.*)$/.exec(line);
    if (m) {
      k = { label: m[1], answer: m[2], raw: m[3] };
      keys[m[1]] = k;
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      k = null;
      continue;
    }
    if (k && line.trim()) k.raw += " " + line.trim();
    else if (!line.trim()) k = null;
  }
  return { sections, items, keys };
}

export function lettersOf(answer) {
  return (String(answer ?? "").match(/\b[A-F]\b/g) ?? []).map((x) => x);
}
export const letterIdx = letterIndex;

// "**Why A and C attract:** text" -> { A: text, C: text }
export function whyAttracts(raw) {
  const out = {};
  const re = /\*\*Why ([A-F](?:(?:,\s*and|,|\s+and)\s*[A-F])*) attracts?:\*\*\s*([^*]+)/g;
  let m;
  while ((m = re.exec(raw))) {
    const txt = cleanMd(m[2]);
    for (const L of m[1].match(/[A-F]/g)) out[L] = out[L] ? out[L] + " " + txt : txt;
  }
  return out;
}

// Bold answer segments of an options-table / drag-and-drop key, in order.
export function boldSequence(raw) {
  const out = [];
  const re = /\*\*([^*]+?)\*\*/g;
  let m;
  while ((m = re.exec(raw))) out.push(m[1].replace(/\.$/, "").trim());
  return out;
}
