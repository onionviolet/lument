import { describe, expect, it } from "vitest";
import { isStudyPlace, placeKey, rememberPlace } from "./study-shell";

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
