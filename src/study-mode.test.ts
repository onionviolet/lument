import { it, expect, beforeEach } from "vitest";
import { readSetMode, writeSetMode, hasSetMode, nextAction } from "./study-mode";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
  };
});
it("defaults to Learn and remembers the last mode per set", () => {
  expect(readSetMode("a")).toBe("Learn");
  expect(hasSetMode("a")).toBe(false);
  writeSetMode("a", "Flashcards");
  expect(readSetMode("a")).toBe("Flashcards");
  expect(readSetMode("b")).toBe("Learn");
  store.set("lumen.set-mode.c", "Bogus");
  expect(readSetMode("c")).toBe("Learn");
});
it("survives unavailable storage", () => {
  (globalThis as any).localStorage = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } };
  expect(readSetMode("a")).toBe("Learn");
  expect(() => writeSetMode("a", "Test")).not.toThrow();
});
it("suggests misses, then due cards, then Today", () => {
  expect(nextAction(3, 5)).toEqual({ kind: "missed", count: 3 });
  expect(nextAction(0, 5)).toEqual({ kind: "due", count: 5 });
  expect(nextAction(0, 0)).toEqual({ kind: "today" });
});
