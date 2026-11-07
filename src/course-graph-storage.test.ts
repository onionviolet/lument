import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";
import { blank, type Course } from "./model";
import { readCourseGraph, saveCourseGraph } from "./course-graph";

it("persists new structure-note identity and replacements while rejecting a stale tab", async () => {
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  const firstTab = await import("./db");
  const course: Course = {
    id: "course",
    title: "Course",
    subject: "Math",
    description: "",
    objectives: [],
  };
  const initial = blank();
  initial.courses = [course];
  await firstTab.loadOrSeed(() => initial);
  const firstGraph = readCourseGraph(initial, course).graph;
  const first = saveCourseGraph(initial, course, firstGraph);
  await firstTab.save(first);
  vi.resetModules();
  const secondTab = await import("./db");
  const loaded = (await secondTab.load())!;
  expect(readCourseGraph(loaded, course).graph).toEqual(firstGraph);
  const nextGraph = structuredClone(firstGraph);
  nextGraph.units[0].title = "Updated";
  const next = saveCourseGraph(first, course, nextGraph);
  await firstTab.save(next);
  const staleGraph = structuredClone(firstGraph);
  staleGraph.units[0].title = "Stale";
  const stale = saveCourseGraph(loaded, course, staleGraph);
  await expect(secondTab.save(stale)).rejects.toThrow();
  vi.resetModules();
  const reloaded = (await (await import("./db")).load())!;
  expect(readCourseGraph(reloaded, course).graph.units[0].title).toBe(
    "Updated",
  );
  expect(readCourseGraph(reloaded, course).document!.revisions).toHaveLength(2);
});
