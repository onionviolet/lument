import type { Note } from "./model";

// Text outside fenced and inline code, where links, tags and dollars mean something.
const CODE = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/g;

function outsideCode(text: string, fn: (plain: string) => string) {
  return text
    .split(CODE)
    .map((part, i) => (i % 2 ? part : fn(part)))
    .join("");
}

// A `$` before a digit is a price, not math, when the next `$` also sits before a
// digit or never comes ("I paid $5 and then $10"). `$2x+1$` and `$ x $` stay math.
export function protectCurrency(text: string) {
  if (!text.includes("$")) return text;
  return outsideCode(text, (plain) => {
    let out = "";
    for (let i = 0; i < plain.length; i++) {
      const c = plain[i];
      if (c === "\\") {
        out += c + (plain[i + 1] ?? "");
        i++;
      } else if (c === "$" && plain[i + 1] === "$") {
        const end = plain.indexOf("$$", i + 2);
        const stop = end < 0 ? plain.length : end + 2;
        out += plain.slice(i, stop);
        i = stop - 1;
      } else if (c === "$" && /\d/.test(plain[i + 1] ?? "")) {
        const close = nextDollar(plain, i + 1);
        const priced =
          close < 0 ||
          /\s/.test(plain[close - 1]) ||
          /\d/.test(plain[close + 1] ?? "");
        out += priced ? "\\$" : c;
      } else out += c;
    }
    return out;
  });
}

function nextDollar(s: string, from: number) {
  for (let i = from; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "\n" && s[i + 1] === "\n") return -1;
    else if (s[i] === "$") return i;
  }
  return -1;
}

const WIKILINK = /\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]+?))?\]\]/g;
const TAG = /(^|[\s(])#([A-Za-z][\w-]*(?:\/[\w-]+)*)(?![\w/#=-])/g;

const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export function findNote(notes: Note[], title: string) {
  const k = key(title);
  return notes.find((n) => key(n.title) === k);
}

export const wikilinkTitles = (body: string) => {
  const found: string[] = [];
  outsideCode(body, (plain) => {
    for (const m of plain.matchAll(WIKILINK)) found.push(m[1].trim());
    return plain;
  });
  return found;
};

// `[[Title]]` or `[[Title|label]]` becomes a note link; an unknown title stays visible.
export function resolveWikilinks(body: string, notes: Note[]) {
  if (!body.includes("[[")) return body;
  return outsideCode(body, (plain) =>
    plain.replace(WIKILINK, (_m, title: string, label?: string) => {
      const target = findNote(notes, title);
      const text = (label || title).trim();
      return target
        ? `[${text}](#note=${encodeURIComponent(target.id)})`
        : `${text} *(no note by that title)*`;
    }),
  );
}

// `#math/algebra` counts as `#math/algebra` and its parent `#math`.
export function tagsOf(body: string) {
  const tags = new Set<string>();
  outsideCode(body, (plain) => {
    for (const m of plain.matchAll(TAG)) {
      const parts = m[2].toLowerCase().split("/");
      for (let i = 1; i <= parts.length; i++) tags.add(parts.slice(0, i).join("/"));
    }
    return plain;
  });
  return [...tags].sort();
}

export const hasTag = (note: Note, tag: string) => tagsOf(note.body).includes(tag);

export const backlinks = (note: Note, notes: Note[]) =>
  notes.filter(
    (n) =>
      n.id !== note.id &&
      wikilinkTitles(n.body).some((t) => key(t) === key(note.title)),
  );

export const HISTORY_LIMIT = 20;
export const HISTORY_GAP_MS = 60_000;

// Keep a snapshot of the previous text when a note changes, at most one a minute,
// so typing does not fill the history and the last edit is always recoverable.
export function withHistory(
  before: Note | undefined,
  after: Note,
  force = false,
): Note {
  if (!before || before.body === after.body) return after;
  const history = before.history ?? [];
  const last = history[history.length - 1];
  const stamp = before.updated;
  if ((!force && last && stamp - last.at < HISTORY_GAP_MS) || !before.body.trim())
    return { ...after, history };
  return {
    ...after,
    history: [...history, { at: stamp, title: before.title, body: before.body }].slice(
      -HISTORY_LIMIT,
    ),
  };
}
