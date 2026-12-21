import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blank } from "../model";
import { importGuide, progressFor, saveProgress } from "../guide";
import { exportBackup, readBackup } from "../backup";
import { readDeskSpot, writeDeskSpot, isStudyPlace, placeKey, rememberPlace } from "./study-shell";

describe("study shelf places", () => {
  it("never offers an admin page as the place to return to", () => {
    for (const page of ["settings", "trash", "stats", "questions", "ai", "home", "sets"]) expect(isStudyPlace({ page })).toBe(false);
    expect(isStudyPlace({ page: "courses" })).toBe(false);
    expect(isStudyPlace({ page: "courses", courseId: "c1" })).toBe(true);
    expect(isStudyPlace({ page: "file-study" })).toBe(true);
    expect(isStudyPlace({ page: "sources" })).toBe(false);
  });
  it("keeps one entry per material, newest first, and ignores admin pages", () => {
    let places = rememberPlace([], { page: "set", selected: "a" });
    places = rememberPlace(places, { page: "file-study" });
    places = rememberPlace(places, { page: "study", selected: "a", sessionId: "s1" });
    places = rememberPlace(places, { page: "settings" });
    expect(places.map(placeKey)).toEqual(["set:a", "file-study"]);
    expect(places[0].page).toBe("study");
  });
  it("keeps at most five places", () => {
    let places = [] as ReturnType<typeof rememberPlace>;
    for (const id of "abcdefg") places = rememberPlace(places, { page: "set", selected: id });
    expect(places.map(placeKey)).toEqual(["set:g", "set:f", "set:e", "set:d", "set:c"]);
  });
});

describe("study shelf reading spot", () => {
  const sheet = JSON.parse(readFileSync(new URL("../../studio/examples/number-theory-review.sheet.json", import.meta.url), "utf8"));
  const w = importGuide(blank(), sheet).workspace;
  const g = w.guides![0];

  it("restores the selected question alongside existing guide state without recording a score", async () => {
    const started = saveProgress(w, g, () => ({ tryFirst: true, widgets: { table: ["keep"] } }));
    const saved = writeDeskSpot(started, g, "Q2");
    expect(writeDeskSpot(saved, g, "Q2")).toBe(saved);
    const backup = await exportBackup(saved, async () => undefined);
    const copy = (await readBackup(backup.blob)).workspace;
    expect(readDeskSpot(copy, copy.guides![0])).toBe("Q2");
    expect(progressFor(copy, g)).toMatchObject({ tryFirst: true, widgets: { table: ["keep"] } });
    expect(copy.guideAttempts ?? []).toEqual([]);
  });

  it("ignores missing items, stale writes and bookmarks from an older revision", () => {
    expect(writeDeskSpot(w, g, "absent")).toBe(w);
    const saved = writeDeskSpot(w, g, "Q2");
    const next = { ...g, current: "later", revisions: [...g.revisions, { ...g.revisions[0], id: "later" }] };
    const revised = { ...saved, guides: [next] };
    expect(readDeskSpot(revised, next)).toBeNull();
    expect(writeDeskSpot(revised, g, "Q3")).toBe(revised);
  });
});
