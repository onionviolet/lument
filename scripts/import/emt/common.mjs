import { createHash } from "node:crypto";

export const sha8 = (bytes) =>
  createHash("sha256").update(bytes).digest("hex").slice(0, 8);

export const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const batchIdFor = (slug, bytes) => `emt-${slugify(slug)}-${sha8(bytes)}`;

// Stable pretty JSON. Key order comes from construction order, so output is deterministic.
export const stable = (v) => JSON.stringify(v, null, 2) + "\n";

// Strip markdown emphasis and collapse whitespace. Content is otherwise untouched.
export function cleanMd(s) {
  return String(s ?? "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1$2")
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export const stripHtml = (s) =>
  String(s ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();

export const optKey = (s) =>
  s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

export const letterId = (i) => String.fromCharCode(97 + i);
export const letterIndex = (L) => L.toUpperCase().charCodeAt(0) - 65;

export const VIRGINIA_RE = /\bVirginia\b|\bOEMS\b|12VAC5/i;
export const VIRGINIA_NOTE =
  "Virginia regulatory detail unverified; needs a dated OEMS or protocol record";

export const MENTAL_ACTIONS = [
  "branch selection",
  "next best action",
  "discrimination",
  "trend and reassessment",
  "mechanism to consequence",
  "contraindication or exception",
  "sequence reconstruction",
  "course-final recall",
];

export function mapMentalAction(text) {
  const t = String(text ?? "").toLowerCase();
  let best = null;
  for (const m of MENTAL_ACTIONS) {
    const i = t.indexOf(m);
    if (i >= 0 && (best === null || i < best.i)) best = { i, m };
  }
  return best ? best.m : undefined;
}

export function mapTarget(text, dflt) {
  const t = String(text ?? "").toLowerCase();
  if (!t.trim()) return dflt;
  const n = /nremt|national registry/.test(t);
  const c = /course|final/.test(t);
  return n && c ? "both" : n ? "nremt" : c ? "course-final" : dflt;
}

export const DOMAIN_BY_HEADING = [
  [/scene size-?up/i, "scene-size-up"],
  [/primary assessment/i, "primary-assessment"],
  [/secondary assessment/i, "secondary-assessment"],
  [/patient treatment|treatment and transport/i, "treatment-transport"],
  [/\boperations\b/i, "operations"],
];
export function domainFromHeading(h) {
  for (const [re, id] of DOMAIN_BY_HEADING) if (re.test(h)) return id;
  return undefined;
}

// "pp 632-633 and 662-663" -> "632-633, 662-663"
export function parsePages(text) {
  const m = /\bpp?\.?\s*(\d+(?:\s*-\s*\d+)?(?:\s*(?:,|and)\s*\d+(?:\s*-\s*\d+)?)*)/i.exec(
    text ?? "",
  );
  if (!m) return undefined;
  return m[1]
    .split(/\s*(?:,|and)\s*/)
    .map((x) => x.replace(/\s+/g, ""))
    .join(", ");
}
export const firstPage = (pages) => {
  const m = /\d+/.exec(pages ?? "");
  return m ? Number(m[0]) : undefined;
};

// Chapter and pages from a free-form citation. Uses the first chapter segment.
export function parseCitation(text) {
  const out = {};
  const segs = String(text ?? "").split(/;/);
  for (const seg of segs) {
    const ch = /\bch(?:apter)?\.?\s*(\d{1,2})\b/i.exec(seg);
    const pg = parsePages(seg);
    if (ch && out.aaosChapter === undefined) out.aaosChapter = Number(ch[1]);
    if (pg && out.aaosPages === undefined) out.aaosPages = pg;
    if (out.aaosChapter !== undefined && out.aaosPages !== undefined) break;
  }
  if (out.aaosPages === undefined) {
    const pg = parsePages(text);
    if (pg) out.aaosPages = pg;
  }
  return out;
}
