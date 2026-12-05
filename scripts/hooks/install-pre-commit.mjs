#!/usr/bin/env node
// Installs the shared pre-commit hook into the repo's common git dir (all worktrees share it).
// The hook runs scripts/hooks/pre-commit-scan.mjs from the current worktree and does nothing
// when that script is absent. Usage: node scripts/hooks/install-pre-commit.mjs [--force]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

const MARK = "# lumen-pre-commit-scan v1";
export const HOOK = `#!/bin/sh
${MARK}
top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
script="$top/scripts/hooks/pre-commit-scan.mjs"
[ -f "$script" ] || exit 0
command -v node >/dev/null 2>&1 || { echo "pre-commit scan skipped: node not on PATH" >&2; exit 0; }
exec node "$script"
`;

const git = (a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const common = git(["rev-parse", "--git-common-dir"]);
const dir = join(isAbsolute(common) ? common : resolve(common), "hooks");
const target = join(dir, "pre-commit");
const force = process.argv.includes("--force");

if (existsSync(target)) {
  const current = readFileSync(target, "utf8");
  if (current === HOOK) { console.log(`Hook already installed: ${target}`); process.exit(0); }
  if (!force && !current.includes("lumen-pre-commit-scan")) {
    console.error(`A different pre-commit hook exists at ${target}. Re-run with --force to replace it.`);
    process.exit(1);
  }
}
mkdirSync(dir, { recursive: true });
writeFileSync(target, HOOK);
chmodSync(target, 0o755);
console.log(`Installed pre-commit scan hook: ${target}`);
