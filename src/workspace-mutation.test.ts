import { expect, it } from "vitest";
import { blank, newSet, type Workspace } from "./model";
import { merge } from "./storage";
import { applyLatestWorkspace } from "./useWorkspace";

function boundary(initial: Workspace) {
  const latest = { current: initial as Workspace | null };
  let undo: Workspace | null = null;
  let commits = 0;
  return {
    latest,
    mutate: (fn: (w: Workspace) => Workspace) => applyLatestWorkspace(latest, fn, (_next, previous) => { undo = previous; commits++; }),
    external: (fn: (w: Workspace) => Workspace) => applyLatestWorkspace(latest, fn, () => { undo = null; commits++; }),
    undo: () => undo,
    commits: () => commits,
  };
}

it("merges a restore after media completes into intervening background writes and uses that exact latest state for undo", async () => {
  const initial = blank(), incoming = blank();
  incoming.sets = [{ ...newSet("Synthetic restored set"), id: "restored" }];
  const state = boundary(initial);
  let finishMedia!: () => void;
  let mediaWrites = 0;
  const media = new Promise<void>((resolve) => { finishMedia = resolve; mediaWrites++; });
  const restore = async () => {
    await media;
    state.mutate((current) => merge(current, incoming));
  };
  const restoring = restore();
  // Two writes before React needs to render must each see the prior write.
  state.external((current) => ({ ...current, sets: [...current.sets, { ...newSet("Synthetic background set"), id: "background" }] }));
  state.external((current) => ({ ...current, sets: current.sets.map((set) => ({ ...set, description: "Latest edit" })) }));
  const beforeRestore = state.latest.current;
  finishMedia();
  await restoring;
  expect(state.latest.current!.sets.map((set) => set.id)).toEqual(["background", "restored"]);
  expect(state.latest.current!.sets[0].description).toBe("Latest edit");
  expect(state.undo()).toBe(beforeRestore);
  expect(state.undo()!.sets.map((set) => set.id)).toEqual(["background"]);
  expect(mediaWrites).toBe(1);
  expect(state.commits()).toBe(3);
  expect(initial.sets).toEqual([]);
});

it("reports a newly overlapping restore synchronously to its caller without changing workspace or undo", () => {
  const initial = blank(), incoming = blank();
  incoming.sets = [{ ...newSet("Synthetic restore"), id: "same-id" }];
  const state = boundary(initial);
  state.external((current) => ({ ...current, sets: [{ ...newSet("Synthetic intervening background write"), id: "same-id" }] }));
  state.mutate((current) => ({ ...current, preferences: { ...current.preferences, goal: 42 } }));
  const current = state.latest.current, undo = state.undo(), commits = state.commits();
  let error = "";
  try { state.mutate((latest) => merge(latest, incoming)); }
  catch (e) { error = (e as Error).message; }
  expect(error).toMatch(/overlap/i);
  expect(state.latest.current).toBe(current);
  expect(state.undo()).toBe(undo);
  expect(state.commits()).toBe(commits);
});

it("evaluates a latest-state transform once, with no commit for an identity change", () => {
  const state = boundary(blank());
  let calls = 0;
  state.mutate((current) => { calls++; return current; });
  expect(calls).toBe(1);
  expect(state.commits()).toBe(0);
  expect(state.undo()).toBeNull();
});
