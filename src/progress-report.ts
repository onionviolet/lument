import { band, placedItems, type Band, type Placed } from "./emt";
import type { Workspace } from "./model";

// Per-topic practice record from the learner's own attempts, grouped by NREMT domain,
// AAOS chapter or collection. Counts with their denominators come first; a percentage
// appears only once there are enough attempts to mean something, and nothing here is a
// proficiency level, ability score or pass prediction.
export type ReportGroup = "domain" | "chapter" | "collection";

export interface ProgressRow {
  key: string;
  label: string;
  items: number;
  seenItems: number;
  attempts: number;
  correct: number;
  accuracy?: number; // whole percent, set only when attempts >= MIN_FOR_PERCENT
  sittings: number;
  lastSeen?: number;
  band: Band;
}

export const MIN_FOR_PERCENT = 5;

const keyOf = (p: Placed, group: ReportGroup): { key: string; label: string } | undefined => {
  if (group === "collection") return { key: p.collectionId, label: p.collection };
  if (group === "chapter") {
    const c = p.q.meta?.aaosChapter;
    return c === undefined ? undefined : { key: String(c), label: `Chapter ${c}` };
  }
  return p.domain ? { key: p.domain, label: p.domain } : undefined;
};

export function progressRows(
  w: Workspace,
  group: ReportGroup,
  labelOf: (key: string, fallback: string) => string = (_k, f) => f,
): ProgressRow[] {
  const placed = placedItems(w);
  const groups = new Map<string, { label: string; ids: Set<string> }>();
  for (const p of placed) {
    const k = keyOf(p, group);
    if (!k) continue;
    const g = groups.get(k.key) ?? { label: labelOf(k.key, k.label), ids: new Set() };
    g.ids.add(p.q.id);
    groups.set(k.key, g);
  }
  const attempts = w.questionAttempts || [];
  const rows = [...groups.entries()].map(([key, g]) => {
    const atts = attempts.filter((a) => g.ids.has(a.snapshot.id));
    const correct = atts.filter((a) => a.correct).length;
    return {
      key,
      label: g.label,
      items: g.ids.size,
      seenItems: new Set(atts.map((a) => a.snapshot.id)).size,
      attempts: atts.length,
      correct,
      accuracy:
        atts.length >= MIN_FOR_PERCENT
          ? Math.round((correct / atts.length) * 100)
          : undefined,
      sittings: new Set(atts.map((a) => a.runId)).size,
      lastSeen: atts.length ? Math.max(...atts.map((a) => a.time)) : undefined,
      band: band(atts.length),
    } satisfies ProgressRow;
  });
  return group === "chapter"
    ? rows.sort((a, b) => Number(a.key) - Number(b.key))
    : rows.sort((a, b) => a.label.localeCompare(b.label));
}

const cell = (v: string | number | undefined) => {
  const s = v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function progressCsv(rows: ProgressRow[], group: ReportGroup): string {
  const head = [
    group,
    "questions",
    "questions_seen",
    "attempts",
    "correct",
    "accuracy_percent",
    "sittings",
    "last_seen",
    "evidence",
  ];
  const lines = rows.map((r) =>
    [
      r.label,
      r.items,
      r.seenItems,
      r.attempts,
      r.correct,
      r.accuracy,
      r.sittings,
      r.lastSeen === undefined ? "" : new Date(r.lastSeen).toISOString(),
      r.band,
    ]
      .map(cell)
      .join(","),
  );
  return [head.join(","), ...lines].join("\n") + "\n";
}
