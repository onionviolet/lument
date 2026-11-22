export const readingKinds = ["source", "note", "link", "aid"] as const;

export type ReadingItem = {
  kind: (typeof readingKinds)[number];
  target: string;
  title: string;
  scope: string;
  page?: number;
  revision?: string;
  done?: boolean;
};

export type ReadingDay = {
  id: string;
  date: string;
  topic: string;
  items: ReadingItem[];
};

export function validClassDate(date: string) {
  if (!date) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}

export function validReadingLink(target: string) {
  try {
    const url = new URL(target);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function validReadingItem(value: unknown): value is ReadingItem {
  const item = value as Partial<ReadingItem> | null;
  return (
    !!item &&
    readingKinds.some((kind) => kind === item.kind) &&
    typeof item.target === "string" &&
    !!item.target.trim() &&
    typeof item.title === "string" &&
    !!item.title.trim() &&
    typeof item.scope === "string" &&
    ((item.kind !== "link" && item.kind !== "aid") ||
      validReadingLink(item.target)) &&
    (item.page === undefined ||
      (item.kind === "source" &&
        Number.isSafeInteger(item.page) &&
        item.page > 0)) &&
    (item.revision === undefined ||
      (item.kind === "source" && typeof item.revision === "string" && !!item.revision)) &&
    (item.done === undefined || typeof item.done === "boolean")
  );
}

export function validReadingSchedule(value: unknown): value is ReadingDay[] {
  if (!Array.isArray(value)) return false;
  return (
    value.every(
      (day) =>
        day &&
        typeof day.id === "string" &&
        !!day.id &&
        typeof day.date === "string" &&
        validClassDate(day.date) &&
        typeof day.topic === "string" &&
        !!day.topic.trim() &&
        Array.isArray(day.items) &&
        day.items.every(validReadingItem) &&
        new Set(day.items.map(readingItemKey)).size === day.items.length,
    ) &&
    new Set(value.map((day) => day.id)).size === value.length &&
    new Set(value.map((day) => dayKey(day))).size === value.length
  );
}

export function readingItemKey(item: ReadingItem) {
  return JSON.stringify([item.kind, item.target, item.page, item.scope, item.revision]);
}

export function dayKey(day: Pick<ReadingDay, "date" | "topic">) {
  return JSON.stringify([day.date, day.topic.trim().toLowerCase()]);
}

export function localClassDate(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

export function isStudyAid(item: ReadingItem) {
  return item.kind === "note" || item.kind === "aid";
}

export function readingSections(days: ReadingDay[], today: string) {
  const sections = {
    Today: [] as ReadingDay[],
    "Still to read": [] as ReadingDay[],
    Upcoming: [] as ReadingDay[],
    Past: [] as ReadingDay[],
    Unscheduled: [] as ReadingDay[],
  };
  for (const day of [...days].sort(
    (a, b) => a.date.localeCompare(b.date) || a.topic.localeCompare(b.topic),
  )) {
    if (!day.date) sections.Unscheduled.push(day);
    else if (day.date === today) sections.Today.push(day);
    else if (day.date > today) sections.Upcoming.push(day);
    else if (day.items.some((item) => !isStudyAid(item) && !item.done))
      sections["Still to read"].unshift(day);
    else sections.Past.unshift(day);
  }
  return Object.entries(sections);
}

export function importReadingRows(
  input: string,
  existing: ReadingDay[],
  resolve: (kind: "source" | "note", title: string) => string | undefined,
  newId: () => string,
) {
  const days = new Map(
    existing.map((day) => [dayKey(day), { ...day, items: [...day.items] }]),
  );
  const rows = input.split(/\r?\n/).filter((line) => line.trim());
  if (!rows.length || rows.length > 500)
    throw new Error("Paste 1 to 500 reading rows.");
  rows.forEach((row, index) => {
    const cells = row.split("\t").map((cell) => cell.trim());
    const [date, topic, kind, title, reference, scope = "", start] = cells;
    const target =
      kind === "source" || kind === "note"
        ? resolve(kind, reference || title)
        : reference;
    const item = {
      kind,
      title,
      target,
      scope,
      ...(start ? { page: Number(start) } : {}),
    };
    if (
      cells.length < 5 ||
      cells.length > 7 ||
      !topic ||
      !validClassDate(date) ||
      !validReadingItem(item)
    )
      throw new Error(
        `Row ${index + 1} has an invalid date, item, or reference. Saved items must match one exact title.`,
      );
    const key = dayKey({ date, topic });
    const day = days.get(key) ?? { id: newId(), date, topic, items: [] };
    if (
      !day.items.some((saved) => readingItemKey(saved) === readingItemKey(item))
    )
      day.items.push(item);
    days.set(key, day);
  });
  return [...days.values()];
}

/** Only infer jump targets from explicit PDF page numbers, never print pagination. */
export function assignedPdfPages(scope: string, total: number) {
  if (!total) return undefined;
  if (/^full (declaration|document)\.?$/i.test(scope.trim())) {
    return { count: total, ranges: [] };
  }
  const label = [...scope.matchAll(/\bPDF\s+pp?\.\s*/gi)].at(-1);
  const clause = label && /^(.+?)\.?$/.exec(scope.slice(label.index + label[0].length).trim());
  if (!clause) return undefined;
  const ranges: { start: number; end: number }[] = [];
  const pages = new Set<number>();
  for (const part of clause[1].split(/\s*(?:,\s*(?:and\s+)?|\band\b)\s*/i)) {
    const match = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(part);
    if (!match) return undefined;
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > total) return undefined;
    ranges.push({ start, end });
    for (let page = start; page <= end; page++) pages.add(page);
  }
  return { count: pages.size, ranges };
}

export function assignedReadingPosition(
  ranges: { start: number; end: number }[],
  page: number,
) {
  const sections: typeof ranges = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = sections.at(-1);
    if (last && range.start <= last.end + 1)
      last.end = Math.max(last.end, range.end);
    else sections.push({ ...range });
  }
  return {
    remaining: sections.reduce(
      (sum, range) =>
        sum + Math.max(0, range.end - Math.max(range.start, page) + 1),
      0,
    ),
    currentAssigned: sections.some(
      ({ start, end }) => page >= start && page <= end,
    ),
    nextSection: sections.find(({ start }) => start > page)?.start,
  };
}

/**
 * How far the last opened page is through an assignment. It tracks position,
 * not proof of reading, so the Read checkbox stays the learner's call.
 */
export function assignedReadingProgress(
  scope: string,
  total: number,
  resumePage?: number,
) {
  const amount = assignedPdfPages(scope, total);
  if (!amount) return undefined;
  const ranges = amount.ranges.length
    ? amount.ranges
    : [{ start: 1, end: total }];
  return {
    total: amount.count,
    left:
      resumePage === undefined
        ? amount.count
        : assignedReadingPosition(ranges, resumePage).remaining,
    started: resumePage !== undefined,
  };
}
