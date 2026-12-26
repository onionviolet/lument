import { describe, expect, it } from "vitest";
import { demo, restoreDestination } from "./demo";
import { merge } from "./storage";
import { blank } from "./model";

describe("restoring onto a fresh library", () => {
  it("uses the backup's sample IDs once and preserves local preferences", () => {
    const local = demo(), incoming = demo();
    local.preferences.theme = "dark";
    incoming.sets[0].cards[0].notes = "My correction";
    const restored = merge(restoreDestination(local, incoming), incoming);
    expect(restored.courses).toEqual(incoming.courses);
    expect(restored.sets).toEqual(incoming.sets);
    expect(restored.sources).toEqual(incoming.sources);
    expect(restored.preferences.theme).toBe("dark");
    expect(local.sets).toHaveLength(incoming.sets.length);
    expect(() => merge(restoreDestination(restored, incoming), incoming)).toThrow(/overlap/);
  });

  it("keeps edited and referenced samples, identical IDs and partial imports", () => {
    const incoming = demo();
    for (const kind of ["edit", "history", "policy", "citation"]) {
      const local = demo();
      if (kind === "edit") local.sets[0].cards[0].notes = "Learner text";
      if (kind === "history") local.reviews.push({ cardId: local.sets[0].cards[0].id } as never);
      if (kind === "policy") local.coursePolicies = [{ id: local.courses[0].id } as never];
      if (kind === "citation") local.courses[0].objectives[0].sourceId = local.sources[1].id;
      expect(restoreDestination(local, incoming)).toBe(local);
    }
    expect(restoreDestination(incoming, structuredClone(incoming))).toBe(incoming);
    expect(restoreDestination(incoming, blank())).toBe(incoming);
  });
});
