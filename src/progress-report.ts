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
  interface Totals {
    key: string;
    label: string;
    items: number;
    seen: Set<string>;
    sittings: Set<string>;
    attempts: number;
    correct: number;
    lastSeen?: number;
  }
  const groups = new Map<string, Totals>();
  const membership = new Map<string, Set<Totals>>();
  for (const p of placedItems(w)) {
    const topic = keyOf(p, group);
    if (!topic) continue;
    let totals = groups.get(topic.key);
    if (!totals) {
      totals = { key: topic.key, label: labelOf(topic.key, topic.label), items: 0,
        seen: new Set(), sittings: new Set(), attempts: 0, correct: 0 };
      groups.set(topic.key, totals);
    }
    const assigned = membership.get(p.q.id) ?? new Set<Totals>();
    if (!assigned.has(totals)) totals.items++;
    assigned.add(totals);
    membership.set(p.q.id, assigned);
  }
  for (const attempt of w.questionAttempts ?? []) {
    const assigned = membership.get(attempt.snapshot.id);
    if (!assigned) continue;
    for (const totals of assigned) {
      totals.attempts++;
      if (attempt.correct) totals.correct++;
      totals.seen.add(attempt.snapshot.id);
      totals.sittings.add(attempt.runId);
      if (totals.lastSeen === undefined || attempt.time > totals.lastSeen) totals.lastSeen = attempt.time;
    }
  }
  const rows = [...groups.values()].map(totals => ({
    key: totals.key, label: totals.label, items: totals.items, seenItems: totals.seen.size,
    attempts: totals.attempts, correct: totals.correct,
    accuracy: totals.attempts >= MIN_FOR_PERCENT ? Math.round((totals.correct / totals.attempts) * 100) : undefined,
    sittings: totals.sittings.size, lastSeen: totals.lastSeen, band: band(totals.attempts),
  }));
  return group === "chapter"
    ? rows.sort((a, b) => Number(a.key) - Number(b.key))
    : rows.sort((a, b) => a.label.localeCompare(b.label));
}

export const csvCell = (v: string | number | undefined) => {
  const s = v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...lines].join("\n") + "\n";
}
