// Local, rule-based suggestions for the capture form. No model is involved and
// nothing here changes a note: the learner applies or dismisses each one.
import type { Course } from "./model";
import { courseCode } from "./course-index";

export type CaptureText = { title?: string; body?: string; link?: string; fileName?: string };
export type CourseSuggestion = { kind: "course"; key: string; courseId: string; code: string; title: string; matched: string; by: "code" | "title" };
export type DateSuggestion = { kind: "date"; key: string; iso: string; label: string; line: string; matched: string };
export type CaptureSuggestion = CourseSuggestion | DateSuggestion;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A phrase matches case-insensitively as whole words; spaces match any run of
// whitespace and "CHIN 3101" also matches "CHIN3101".
function phrase(text: string, p: string) {
  const parts = p.trim().split(/\s+/).map(escape);
  const joined = parts.join("\\s+").replace(/([A-Za-z])\\s\+(\d)/g, "$1\\s*$2");
  return new RegExp(`(?<![A-Za-z0-9])${joined}(?![A-Za-z0-9])`, "i").exec(text)?.[0];
}

// Inference: a course whose code (the part of its title before " · ", or its
// first three words) appears in the text. Failing that, a course whose full
// name (the part after " · ") appears. When one rule finds several courses the
// answer is ambiguous and nothing is suggested.
export function suggestCourse(courses: Course[], text: CaptureText): CourseSuggestion | undefined {
  const haystack = [text.title, text.body, text.link, text.fileName].filter(Boolean).join("\n");
  if (!haystack.trim()) return;
  const find = (by: "code" | "title") => {
    const hits: CourseSuggestion[] = [];
    for (const c of courses) {
      const code = courseCode(c);
      const candidate = by === "code" ? code : c.title.includes(" · ") ? c.title.split(" · ").slice(1).join(" · ") : "";
      if (candidate.replace(/\s+/g, "").length < 4) continue;
      const matched = phrase(haystack, candidate);
      if (matched) hits.push({ kind: "course", key: `course:${c.id}:${matched.toLowerCase()}`, courseId: c.id, code, title: c.title, matched, by });
    }
    return hits;
  };
  const byCode = find("code");
  if (byCode.length) return byCode.length === 1 ? byCode[0] : undefined;
  const byTitle = find("title");
  return byTitle.length === 1 ? byTitle[0] : undefined;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const YEAR = "((?:20)\\d{2})";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const PATTERNS: { re: RegExp; read: (m: RegExpExecArray) => [month: number, day: number, year?: number] }[] = [
  { re: new RegExp(`(?<![A-Za-z0-9/])${MONTH}\\s+${DAY}(?:,?\\s+${YEAR})?(?![\\d/])`, "gi"), read: (m) => [monthIndex(m[1]), +m[2], m[3] ? +m[3] : undefined] },
  { re: new RegExp(`(?<![A-Za-z0-9/.])${DAY}\\s+${MONTH}(?:,?\\s+${YEAR})?(?![A-Za-z0-9/])`, "gi"), read: (m) => [monthIndex(m[2]), +m[1], m[3] ? +m[3] : undefined] },
  { re: /(?<![\d/.-])(\d{4})-(\d{2})-(\d{2})(?![\d/-])/g, read: (m) => [+m[2] - 1, +m[3], +m[1]] },
  { re: /(?<![\d/.-])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/g, read: (m) => [+m[1] - 1, +m[2], m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : undefined] },
];
function monthIndex(name: string) {
  return MONTHS.indexOf(name.slice(0, 3).toLowerCase());
}
const fmt = (d: Date, year: boolean) =>
  d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
const pad = (n: number) => String(n).padStart(2, "0");

// Explicit dates only: "Dec 9", "December 9, 2026", "9 Dec", "12/9", "12/9/26",
// "2026-12-09". Numeric dates are month first. A date without a year is the
// next one on or after today, so one that has already passed rolls into next
// year. Impossible dates (Feb 30, 13/40) are dropped. Relative phrases such as
// "next Tuesday" are not read: they depend on how the learner means them.
export function detectDates(text: CaptureText, now = new Date(), limit = 3): DateSuggestion[] {
  const haystack = [text.title, text.body].filter(Boolean).join("\n");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const found: { at: number; s: DateSuggestion }[] = [];
  for (const { re, read } of PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(haystack); m; m = re.exec(haystack)) {
      const [month, day, given] = read(m);
      if (month < 0 || month > 11 || day < 1 || day > 31) continue;
      if (/\bmay\b/.test(m[0])) continue; // lowercase "may" is a verb
      let year = given ?? today.getFullYear();
      let d = new Date(year, month, day);
      if (given === undefined) {
        // First real occurrence on or after today (Feb 29 may be years away).
        for (let i = 0; i < 5 && (d.getMonth() !== month || d.getDate() !== day || d < today); i++) d = new Date(++year, month, day);
      }
      if (d.getMonth() !== month || d.getDate() !== day) continue;
      const iso = `${year}-${pad(month + 1)}-${pad(day)}`;
      if (found.some((f) => f.s.iso === iso)) continue;
      found.push({ at: m.index, s: { kind: "date", key: `date:${iso}`, iso, label: fmt(d, year !== today.getFullYear()), line: `Date mentioned: ${fmt(d, true)}`, matched: m[0] } });
    }
  }
  return found.sort((a, b) => a.at - b.at).slice(0, limit).map((f) => f.s);
}

export function captureSuggestions(courses: Course[], text: CaptureText, opts: { courseChosen: boolean; dismissed: readonly string[]; now?: Date }): CaptureSuggestion[] {
  const out: CaptureSuggestion[] = [];
  if (!opts.courseChosen) {
    const c = suggestCourse(courses, text);
    if (c) out.push(c);
  }
  out.push(...detectDates(text, opts.now));
  return out.filter((s) => !opts.dismissed.includes(s.key));
}

// The note has no date field, so a detected date is only ever written into the
// body, as a plain line, when the learner asks.
export function addDateLine(body: string, line: string) {
  if (body.includes(line)) return body;
  return body.trim() ? `${body.replace(/\s+$/, "")}\n${line}` : line;
}
