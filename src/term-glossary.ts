import { createContext } from "react";

// A term defined somewhere in the linked folder, shown as a hover card wherever it appears.
export type TermEntry = {
  term: string;
  summary: string;
  details: { label: string; text: string }[];
  // The file name the definition came from, as a readable label.
  source: string;
  // A plain single word defined in a chapter (for example "Chest") only marks its own file.
  local?: boolean;
};
export type TermIndex = ReadonlyMap<string, TermEntry>;

export const TermGlossary = createContext<TermIndex | undefined>(undefined);

const clean = (value: string) =>
  value
    .replace(/\*\*\[(?:write|recognize)\]\*\*/gi, "")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, link: string, label?: string) => label ?? link)
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

// A usable term is a short name, not a sentence, rule label or heading phrase.
function usableTerm(term: string) {
  const words = term.split(/\s+/);
  return term.length >= 3 && term.length <= 40 && words.length <= 4 &&
    !/[,:;?!()]/.test(term) && !/^(rule|slot|step|note|example|why|remember|the|a|an|what|who|how|so|try|take|ensure|determine|minimize|approach|transport)\b/i.test(term) && !/^\d/.test(term);
}

// Bold labels that name a section or exam step rather than a term.
const sectionWords = new Set(["treatment", "assessment", "management", "transport", "head", "neck", "chest", "abdomen",
  "pelvis", "back", "extremities", "packaging", "devices", "summary", "explanation", "overview", "examples", "scope"]);

// Three authored shapes feed the index:
// 1. "## Terms" rows: term | definition | alias
// 2. Definition quotes: > **Term.** definition, with an optional *In plain terms: ...* summary
// 3. Card files: "## Name" sections that carry an "**In one sentence:**" line, like the EMT drug cards
export function extractTerms(markdown: string, file: string) {
  const source = file.replace(/[_-]+/g, " ").trim();
  const terms = new Map<string, TermEntry>();
  const add = (entry: TermEntry, aliases: string[] = []) => {
    for (const label of [entry.term, ...aliases]) {
      const key = label.toLowerCase();
      if (usableTerm(label) && !terms.has(key)) terms.set(key, entry);
    }
  };
  const sections = markdown.split(/^(?=##\s)/m);
  for (const section of sections) {
    const heading = /^##\s+(.+?)\s*#*\s*$/m.exec(section)?.[1]?.trim() ?? "";
    if (/^terms$/i.test(heading)) {
      for (const line of section.split(/\r?\n/).slice(1)) {
        const [term, definition, ...aliases] = line.replace(/^\s*[-*]\s+/, "").split("|").map((part) => part.trim());
        if (term && definition) add({ term, summary: clean(definition), details: [], source }, aliases.filter((alias) => alias && !alias.includes("=")));
      }
      continue;
    }
    const fields = [...section.matchAll(/^\*\*([^*\n]+?):\*\*[\t ]*(.+)$/gm)].map(([, label, text]) => ({ label: label.trim(), text: clean(text) }));
    const sentence = fields.find((field) => /^in one sentence$/i.test(field.label));
    if (heading && sentence) {
      add({ term: heading, summary: sentence.text, details: fields.filter((field) => field !== sentence), source });
    }
  }
  for (const [, term, rest] of markdown.matchAll(/^>[\t ]*\*\*([^*\n]+?)\.\*\*[\t ]*(.+)$/gm)) {
    const plain = /\*In plain terms:\s*([^*]+)\*/i.exec(rest)?.[1];
    const full = clean(rest.replace(/\*In plain terms:[^*]+\*/i, ""));
    const summary = clean(plain ?? full);
    if (!summary) continue;
    const name = term.trim();
    if (sectionWords.has(name.toLowerCase())) continue;
    const local = !/\s/.test(name) && !/^[A-Z0-9/-]{2,}$/.test(name);
    add({ term: name, summary, details: plain && full ? [{ label: "Definition", text: full }] : [], source, local });
  }
  return terms;
}

// The open file's own definitions win. Among other files the fuller entry wins (a drug card over
// a one-line chapter definition), and local single-word terms stay in their own file.
export function mergeTerms(own: Map<string, TermEntry>, others: Map<string, TermEntry>[]) {
  const merged = new Map(own);
  for (const index of others) {
    for (const [key, entry] of index) {
      if (entry.local || own.has(key)) continue;
      const current = merged.get(key);
      if (!current || entry.details.length > current.details.length) merged.set(key, entry);
    }
  }
  return merged;
}
