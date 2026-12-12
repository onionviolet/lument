import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

test("Vitest collects this checkout's tests and skips nested checkouts", () => {
  mkdirSync("work", { recursive: true });
  const root = mkdtempSync("work/discovery-");
  try {
    copyFileSync("vite.config.ts", join(root, "vite.config.ts"));
    for (const dir of ["src", ".worktrees/other/src", ".claude/worktrees/other/src", "work/copy/src"]) {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(join(root, dir, "probe.test.ts"), "");
    }
    const files = execFileSync(process.execPath, [
      resolve("node_modules/vitest/vitest.mjs"), "list", "--filesOnly",
    ], { cwd: root, encoding: "utf8" });
    expect(files.trim().replaceAll("\\", "/").split(/\r?\n/)).toEqual(["src/probe.test.ts"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 15000);
