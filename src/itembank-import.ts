import {
  validateItem,
  ruleFor,
  type ChoiceItem,
  type ChoiceFormat,
  type ChoiceOption,
  type ItemRow,
} from "./assessment";
import { importDraftBody } from "./emt";
import type { Source, Workspace } from "./model";

// Reads an itembank bank (Markdown with `Qn.` blocks) into Lumen authoring drafts.
// Only the types Lumen can grade deterministically come across; itembank's short,
// visual and check items are reported, not converted. Everything arrives as a draft
// and still needs the learner's source check before it can be saved or practiced.

export interface Skipped {
  label: string;
  reason: string;
}
export interface ParsedBank {
  hash: string;
  items: ChoiceItem[];
  skipped: Skipped[];
}

const FORMAT: Record<string, ChoiceFormat> = {
  mc: "single-choice",
  multi: "multiple-response",
  table: "options-table",
  dnd: "category-sort",
  build: "ordering",
};

// Small, synchronous and stable. It names a source revision; it is not a security hash.
export function bankHash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0") + "-" + text.length.toString(16);
}

const START = /^Q(\d+)\.[ \t]+/;
const FIELD =
  /^(\[[A-Z-]+:|WHY BEST:|KEY DISCRIMINATOR:|SECOND-BEST:|DISTRACTOR ANALYSIS:|TRAP:|CONFIDENCE:|CORRECT:|MODEL:|RUBRIC:|STARTER:|ROW\)|ITEM\)|STEP\)|CASE\)|[A-H]\))/;

function tag(lines: string[], name: string) {
  const re = new RegExp("^\\[" + name + ":\\s*(.*?)\\]\\s*$");
  for (const l of lines) {
    const m = l.match(re);
    if (m) return m[1].trim();
  }
  return "";
}

// A field's text runs from its label to the next field, with wrapped lines joined.
function section(lines: string[], label: string) {
  const at = lines.findIndex((l) => l.startsWith(label));
  if (at < 0) return "";
  const out = [lines[at].slice(label.length).trim()];
  for (let i = at + 1; i < lines.length; i++) {
    if (FIELD.test(lines[i]) || START.test(lines[i])) break;
    out.push(lines[i].trim());
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

function distractors(lines: string[]) {
  const at = lines.findIndex((l) => l.startsWith("DISTRACTOR ANALYSIS:"));
  const by = new Map<string, string>();
  if (at < 0) return by;
  for (let i = at + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s*-\s*([A-H])\)\s*(.*)$/);
    if (m) by.set(m[1], m[2].trim());
    else if (lines[i].trim() && !/^\s*-/.test(lines[i]) && FIELD.test(lines[i]))
      break;
  }
  return by;
}

export function parseItembankBank(text: string, fileName: string): ParsedBank {
  const hash = bankHash(text);
  const rows = text.split("\n");
  const starts: number[] = [];
  rows.forEach((l, i) => {
    if (START.test(l)) starts.push(i);
  });
  const items: ChoiceItem[] = [];
  const skipped: Skipped[] = [];
  const offsets: number[] = [];
  let at = 0;
  for (const l of rows) {
    offsets.push(at);
    at += l.length + 1;
  }
  starts.forEach((from, n) => {
    const to = starts[n + 1] ?? rows.length;
    const lines = rows.slice(from, to);
    const number = lines[0].match(START)![1];
    const label = "Q" + number;
    const excerpt = text
      .slice(offsets[from], to < rows.length ? offsets[to] : text.length)
      .trim();
    try {
      const item = convert(lines, label, hash, fileName, excerpt);
      if (typeof item === "string") skipped.push({ label, reason: item });
      else items.push(item);
    } catch (e) {
      skipped.push({ label, reason: (e as Error).message });
    }
  });
  return { hash, items, skipped };
}

function convert(
  lines: string[],
  label: string,
  hash: string,
  fileName: string,
  excerpt: string,
): ChoiceItem | string {
  const type = (tag(lines, "TYPE") || "mc").toLowerCase();
  const format = FORMAT[type];
  if (!format)
    return type === "short"
      ? "Short answer is marked against a rubric, which Lumen does not auto-grade."
      : `The "${type}" type has no Lumen equivalent yet.`;
  const stem = [lines[0].replace(START, "").replace(/\s*\(difficulty:[^)]*\)\s*$/, "")];
  for (let i = 1; i < lines.length; i++) {
    if (FIELD.test(lines[i])) break;
    if (lines[i].trim()) stem.push(lines[i].trim());
  }
  const prompt = stem.join(" ").trim();
  const supplied = tag(lines, "ID");
  const itemId = "ib:" + (supplied || hash + ":" + label);
  const why = section(lines, "WHY BEST:");
  const discriminator = section(lines, "KEY DISCRIMINATOR:");
  const explanation = [why, discriminator && "Key discriminator: " + discriminator]
    .filter(Boolean)
    .join("\n\n");
  const objective = tag(lines, "OBJECTIVE");
  const q: ChoiceItem = {
    id: itemId,
    revision: 1,
    prompt,
    format,
    options: [],
    key: [],
    rule: ruleFor(format),
    explanation,
    hints: [],
    source: {
      id: "itembank:" + hash,
      revision: hash,
      title: fileName.replace(/\.(md|markdown|txt)$/i, ""),
      excerpt,
    },
    meta: {
      status: "draft",
      origin: { file: fileName, label: objective ? `${label} · ${objective}` : label },
    },
  };
  const oid = (s: string) => itemId + ":" + s;
  if (format === "single-choice" || format === "multiple-response") {
    const by = distractors(lines);
    const options: ChoiceOption[] = [];
    for (const l of lines) {
      const m = l.match(/^([A-H])\)\s*(.*)$/);
      if (m)
        options.push({
          id: oid(m[1]),
          text: m[2].trim(),
          rationale: (by.get(m[1]) || "").replace(/^Correct:\s*/i, ""),
        });
    }
    const letters = (section(lines, "CORRECT:").match(/[A-H]/g) || []).filter(
      (x, i, a) => a.indexOf(x) === i,
    );
    q.options = options;
    q.key = letters.map(oid);
  } else if (format === "ordering") {
    q.options = lines
      .map((l) => l.match(/^STEP\)\s*(.*)$/))
      .filter(Boolean)
      .map((m, i) => ({ id: oid("s" + (i + 1)), text: m![1].trim(), rationale: "" }));
    q.key = q.options.map((o) => o.id);
  } else {
    const cats = tag(lines, "CATEGORIES")
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean);
    q.options = cats.map((c, i) => ({ id: oid("c" + (i + 1)), text: c, rationale: "" }));
    const marker = format === "options-table" ? "ROW)" : "ITEM)";
    const rowsOut: ItemRow[] = [];
    const key: string[] = [];
    for (const l of lines) {
      if (!l.startsWith(marker)) continue;
      const body = l.slice(marker.length);
      const split = body.lastIndexOf("::");
      if (split < 0) throw new Error("A row is missing its :: category.");
      const cat = body.slice(split + 2).trim();
      const option = q.options.find((o) => o.text === cat);
      if (!option) throw new Error(`Row category "${cat}" is not in [CATEGORIES:].`);
      const row: ItemRow = {
        id: oid("r" + (rowsOut.length + 1)),
        text: body.slice(0, split).trim(),
        // Category sorting needs a reason on every token; reuse the item's own.
        rationale:
          format === "category-sort"
            ? why || "Imported without a per-token reason. Add one before review."
            : "",
      };
      rowsOut.push(row);
      key.push(row.id + "=" + option.id);
    }
    q.rows = rowsOut;
    q.key = key;
  }
  if (q.options.some((o) => !o.text))
    throw new Error("An option or category has no text.");
  return validateItem(q);
}

export function bankSource(text: string, fileName: string, now: number): Source {
  const hash = bankHash(text);
  return {
    id: "itembank:" + hash,
    title: fileName.replace(/\.(md|markdown|txt)$/i, ""),
    location: fileName,
    author: "",
    kind: "Markdown",
    current: hash,
    missing: false,
    revisions: [
      { id: hash, text, original: text, name: fileName, modified: now, created: now },
    ],
  };
}

export interface BankImport {
  workspace: Workspace;
  added: number;
  skipped: Skipped[];
}

// Keeps the bank as a source so each draft's excerpt can be checked verbatim, then
// adds the convertible items through the same draft-only path as Lumen's own drafts.
export function importItembankBank(
  w: Workspace,
  text: string,
  fileName: string,
  now = Date.now(),
): BankImport {
  const parsed = parseItembankBank(text, fileName);
  if (!parsed.items.length)
    throw new Error(
      parsed.skipped.length
        ? "No question in this bank can be converted. " +
            parsed.skipped.map((s) => `${s.label}: ${s.reason}`).join(" ")
        : "No Qn. question blocks found in this file.",
    );
  const source = bankSource(text, fileName, now);
  const withSource: Workspace = w.sources.some((s) => s.id === source.id)
    ? w
    : { ...w, sources: [...w.sources, source] };
  const body = JSON.stringify({
    id: "itembank:" + parsed.hash,
    title: source.title,
    items: parsed.items,
    updated: now,
  });
  const result = importDraftBody(withSource, body, now);
  return { workspace: result.workspace, added: result.added, skipped: parsed.skipped };
}
