// Fails when a screen that was moved to the single saving place goes back to handing over a whole library.
import { readdirSync, readFileSync } from "node:fs";
import { sep } from "node:path";
import { expect, it } from "vitest";

const files = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
  .map((f) => [f.split(sep).join("/"), readFileSync("src/" + f, "utf8")] as const);
it("only the workspace hook, storage and the one-time move to the desktop app can save a library", () => {
  const callers = files.filter(([, text]) => /import\s*\{[^}]*\b(save|loadOrSeed)\b[^}]*\}\s*from\s*"[./]*\/(db|storage)"/.test(text) || /\{[^}]*\bsave\b[^}]*\}\s*=\s*await import\("\.\/db"\)/.test(text)).map(([f]) => f).sort();
  expect(callers).toEqual(["tauri-desktop.ts", "useWorkspace.ts"]);
});
it("no screen writes sources or notes by handing over a whole library", () => {
  const whole = /\b(change|mutate|record)\(\s*\{\s*\.\.\.w\b(?:(?!\}\s*\)\s*;?\s*\n)[\s\S]){0,400}?\b(notes|sources):/;
  expect(files.filter(([, text]) => whole.test(text)).map(([f]) => f)).toEqual([]);
});
it("the source screen has no way to hand one over", () => {
  const text = files.find(([f]) => f === "Library.tsx")![1];
  expect(text).not.toMatch(/\bchange\(|\.\.\.w\b/);
});
it("pictures on cards and draft questions land through a slow job", () => {
  for (const [f, text] of files) for (const m of text.matchAll(/await storeMedia\(/g)) {
    const known = ["Library.tsx", "Capture.tsx", "DiagramEditor.tsx", "agent-reading.ts", "QuestionFields.tsx", "board/Board.tsx"];
    expect(known, `${f} stores a file: ${text.slice(m.index - 40, m.index + 20)}`).toContain(f);
  }
});
