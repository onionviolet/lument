import { describe, expect, it } from "vitest";
import { blank } from "./model";
import {
  assignedPdfPages,
  assignedReadingPosition,
  assignedReadingProgress,
  importReadingRows,
  readingSections,
} from "./reading-schedule";
import { validate } from "./storage";

const row = (date: string, topic: string) =>
  [
    date,
    topic,
    "source",
    "Reading",
    "Saved reading",
    "Printed pp. 3-5",
    "2",
  ].join("\t");
const resolve = (_kind: string, title: string) =>
  title === "Saved reading" ? "source-id" : undefined;

describe("reading schedule", () => {
  it("groups multiple assignments for one source and keeps completion on repeat import", () => {
    let counter = 0;
    const input = [
      row("2026-11-09", "Today"),
      row("2026-11-02", "Older"),
      row("2026-11-18", "Later"),
      row("", "Pending"),
    ].join("\n");
    const groups = importReadingRows(input, [], resolve, () =>
      String(++counter),
    );
    groups[1].items[0].done = true;
    const repeated = importReadingRows(input, groups, resolve, () =>
      String(++counter),
    );
    expect(repeated).toEqual(groups);
    expect(
      Object.fromEntries(
        readingSections(repeated, "2026-11-09").map(([label, days]) => [
          label,
          days.map((day) => day.topic),
        ]),
      ),
    ).toEqual({
      Today: ["Today"],
      "Still to read": [],
      Upcoming: ["Later"],
      Past: ["Older"],
      Unscheduled: ["Pending"],
    });
  });

  it("rejects a bad later import row without mutating any saved groups", () => {
    const input = row("2026-11-09", "Human rights");
    const groups = importReadingRows(input, [], resolve, () => "first");
    expect(() =>
      importReadingRows(
        `${row("2026-11-18", "Climate")}\n2026-11-31\tInvalid\tlink\tUnsafe\tjavascript:alert(1)`,
        groups,
        resolve,
        () => "new",
      ),
    ).toThrow(/Row 2/);
    expect(groups).toHaveLength(1);
    expect(groups[0].items[0].target).toBe("source-id");
  });

  it("preserves optional schedules in backups, and rejects unsafe stored links", () => {
    const schedule = importReadingRows(
      row("2026-11-09", "Human rights"),
      [],
      resolve,
      () => "day",
    );
    const course = {
      id: "course",
      title: "Politics",
      subject: "Politics",
      description: "",
      objectives: [],
    };
    const workspace = {
      ...blank(),
      courses: [course, { ...course, id: "new", readingSchedule: schedule }],
    };
    const backup = { format: "lumen-backup", version: 1, workspace };
    expect(validate(backup).courses[1].readingSchedule).toEqual(schedule);
    schedule[0].items[0] = {
      kind: "link",
      title: "Unsafe",
      target: "javascript:alert(1)",
      scope: "",
    };
    expect(() => validate(backup)).toThrow(/valid Lumen/);
  });
});

it("counts only explicit PDF pages and preserves separate jump targets", () => {
  expect(
    assignedPdfPages(
      "Printed pp. 689–713. Skip tables. PDF pp. 1–6, 8–10, 19, and 22–25.",
      26,
    ),
  ).toEqual({
    count: 14,
    ranges: [
      { start: 1, end: 6 },
      { start: 8, end: 10 },
      { start: 19, end: 19 },
      { start: 22, end: 25 },
    ],
  });
  expect(assignedPdfPages("PDF pp. 1–4, 3–5.", 10)?.count).toBe(5);
  expect(assignedPdfPages("Printed pp. 3–5.", 10)).toBeUndefined();
  expect(assignedPdfPages("PDF pp. 1–11.", 10)).toBeUndefined();
});

it("counts remaining assigned pages from the current position and skips gaps", () => {
  const ranges = [
    { start: 22, end: 25 },
    { start: 1, end: 6 },
    { start: 8, end: 10 },
    { start: 19, end: 19 },
    { start: 2, end: 4 },
  ];
  expect(assignedReadingPosition(ranges, 1)).toEqual({
    remaining: 14,
    currentAssigned: true,
    nextSection: 8,
  });
  expect(assignedReadingPosition(ranges, 7)).toEqual({
    remaining: 8,
    currentAssigned: false,
    nextSection: 8,
  });
  expect(assignedReadingPosition(ranges, 19)).toEqual({
    remaining: 5,
    currentAssigned: true,
    nextSection: 22,
  });
  expect(assignedReadingPosition(ranges, 26)).toEqual({
    remaining: 0,
    currentAssigned: false,
    nextSection: undefined,
  });
});

it("reports pages left in an assignment from the last opened page", () => {
  expect(assignedReadingProgress("Ch. 2. PDF pp. 3–6, 10.", 12)).toEqual({ total: 5, left: 5, started: false });
  expect(assignedReadingProgress("Ch. 2. PDF pp. 3–6, 10.", 12, 5)).toEqual({ total: 5, left: 3, started: true });
  expect(assignedReadingProgress("Ch. 2. PDF pp. 3–6, 10.", 12, 11)?.left).toBe(0);
  expect(assignedReadingProgress("Full document.", 4, 2)).toEqual({ total: 4, left: 3, started: true });
  expect(assignedReadingProgress("Printed pp. 3–5.", 12, 4)).toBeUndefined();
});
