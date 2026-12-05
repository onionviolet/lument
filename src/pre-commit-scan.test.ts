import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addedLines, scanLine, scanPath } from "../scripts/hooks/pre-commit-scan.mjs";

const SCRIPT = resolve(__dirname, "../scripts/hooks/pre-commit-scan.mjs");
const INSTALL = resolve(__dirname, "../scripts/hooks/install-pre-commit.mjs");
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
const roots: string[] = [];

// Key-shaped values are built at runtime so this file holds no key-shaped literal.
const fakeAnthropic = () => "sk" + "-ant-" + "Ab1".repeat(12);
const fakeGithub = () => "ghp" + "_" + "Zy9".repeat(12);
const fakeAws = () => "AK" + "IA" + "ABCDEFGH12345678";
const fakeSlack = () => "xox" + "b-" + "1234567890-abcdefghij";
const marker = (c: string, n = 7) => c.repeat(n);

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, env, encoding: "utf8" });
}
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "scan-test-"));
  roots.push(dir);
  git(dir, "init", "-q");
  git(dir, "config", "user.email", "t@example.test");
  git(dir, "config", "user.name", "t");
  return dir;
}
function put(dir: string, rel: string, content: string | Buffer) {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), content);
  git(dir, "add", "-f", rel);
}
function scan(dir: string) {
  const t = Date.now();
  const r = spawnSync("node", [SCRIPT], { cwd: dir, env, encoding: "utf8" });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || ""), ms: Date.now() - t };
}

let dir = "";
beforeEach(() => { dir = repo(); });
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

describe("pre-commit scan: block rules", () => {
  it("blocks secret shapes with file:line", () => {
    put(dir, "a.ts", `const ok = 1;\nconst k = "${fakeAnthropic()}";\n`);
    const r = scan(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/BLOCK a\.ts:2: possible secret \(Anthropic key\)/);
  });
  it("recognises each key family and PEM headers", () => {
    expect(scanLine(`x = "${fakeGithub()}"`)[0].msg).toMatch(/GitHub/);
    expect(scanLine(`x = "${fakeAws()}"`)[0].msg).toMatch(/AWS/);
    expect(scanLine(`x = "${fakeSlack()}"`)[0].msg).toMatch(/Slack/);
    expect(scanLine("-----BEGIN " + "RSA PRIVATE KEY-----")[0].msg).toMatch(/PEM/);
    expect(scanLine("const api_key = '" + "a1b2c3d4".repeat(4) + "';")[0].msg).toMatch(/assignment/);
  });
  it("does not flag realistic fixture words", () => {
    expect(scanLine('const token = "abc";')).toEqual([]);
    expect(scanLine('{ token: "short-token" }')).toEqual([]);
    expect(scanLine('password = "your-password-goes-here-1234"')).toEqual([]);
    expect(scanLine("const token = parseToken(input);")).toEqual([]);
    expect(scanLine('token = "onlylettersnodigitsatallhere"')).toEqual([]);
  });
  it("blocks conflict markers in added lines", () => {
    put(dir, "b.ts", `a\n${marker("<")} HEAD\nb\n${marker("=")}\nc\n${marker(">")} other\n`);
    const r = scan(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/b\.ts:2: merge conflict marker/);
    expect(r.out).toMatch(/b\.ts:4: merge conflict marker/);
    expect(r.out).toMatch(/b\.ts:6: merge conflict marker/);
  });
  it("blocks a file over 5 MB (binary content is not text scanned)", () => {
    put(dir, "big.bin", Buffer.alloc(5 * 1024 * 1024 + 10));
    const r = scan(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/big\.bin: file is 5\.0 MB/);
  });
  it("blocks .local/ paths", () => {
    put(dir, ".local/x", "hello\n");
    expect(scan(dir).out).toMatch(/BLOCK \.local\/x: path under \.local\//);
  });
  it("blocks backups, learner data and database files", () => {
    for (const p of ["x.lumen.zip", "my-backup-2026.json", ".local-data/a.txt", "learner-data/a.txt",
      "Library/WebKit/p/a.txt", "IndexedDB/a.txt", "a.sqlite", "b.db", "outputs/pack.zip"]) {
      expect(scanPath(p).length, p).toBeGreaterThan(0);
    }
    put(dir, "x.lumen.zip", "PK");
    const r = scan(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/x\.lumen\.zip: Lumen backup archive/);
  });
  it("lets synthetic fixtures keep backup-like names", () => {
    expect(scanPath("src/fixtures/old-v2-backup.lumen.zip")).toEqual([]);
    expect(scanPath("src/fixtures/old-v1-backup.json")).toEqual([]);
  });
  it("blocks .env and .env.local but allows .env.example", () => {
    put(dir, ".env", "A=1\n");
    expect(scan(dir).out).toMatch(/BLOCK \.env: environment file/);
    git(dir, "reset", "-q");
    put(dir, ".env.local", "A=1\n");
    expect(scan(dir).code).toBe(1);
    git(dir, "reset", "-q");
    put(dir, ".env.example", "A=\n");
    expect(scan(dir).code).toBe(0);
  });
});

describe("pre-commit scan: warn rules and opt-out", () => {
  it("warns but passes on home paths, console.log, debugger, TODO", () => {
    const home = "/Us" + "ers/someone/project";
    put(dir, "w.ts", `const p = "${home}/x";\nconsole.log(p);\ndebugger;\n// TODO fix\n// FIXME later\n`);
    const r = scan(dir);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/WARN w\.ts:1: absolute \/Users/);
    expect(r.out).toMatch(/WARN w\.ts:2: console\.log or debugger/);
    expect(r.out).toMatch(/WARN w\.ts:3: console\.log or debugger/);
    expect(r.out).toMatch(/WARN w\.ts:4: new TODO/);
    expect(r.out).toMatch(/WARN w\.ts:5: new TODO/);
  });
  it("does not warn about console.log in scripts or tests", () => {
    expect(scanLine("console.log(1);", "scripts/x.mjs")).toEqual([]);
    expect(scanLine("console.log(1);", "src/a.test.ts")).toEqual([]);
    expect(scanLine("console.log(1);", "src/a.ts")).toHaveLength(1);
  });
  it("passes a normal change quietly and fast", () => {
    put(dir, "src/a.ts", "export const a = 1;\n");
    git(dir, "commit", "-qm", "base");
    put(dir, "src/a.ts", "export const a = 2;\nexport const b = 3;\n");
    const r = scan(dir);
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
    expect(r.ms).toBeLessThan(2000);
  });
  it("honors the opt-out marker", () => {
    put(dir, "c.ts", `const k = "${fakeAnthropic()}"; // pre-commit-scan: allow\nconsole.log(1); // pre-commit-scan: allow\n`);
    const r = scan(dir);
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
  });
  it("only scans added lines, not context or removed lines", () => {
    put(dir, "d.ts", `const k = "${fakeAnthropic()}";\n`);
    git(dir, "-c", "core.hooksPath=/dev/null", "commit", "-qm", "base");
    put(dir, "d.ts", `const k = "gone";\nconst z = 1;\n`);
    expect(scan(dir).code).toBe(0);
  });
  it("parses line numbers from a diff", () => {
    const rows = addedLines("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,0 +5,2 @@\n+one\n+two\n");
    expect(rows).toEqual([{ file: "x", line: 5, text: "one" }, { file: "x", line: 6, text: "two" }]);
  });
});

describe("hook installer", () => {
  it("installs into the common git dir, skips a missing script, refuses foreign hooks", () => {
    git(dir, "commit", "-q", "--allow-empty", "-m", "base");
    const run = (...a: string[]) => spawnSync("node", [INSTALL, ...a], { cwd: dir, env, encoding: "utf8" });
    expect(run().status).toBe(0);
    // Script absent in this repo: the hook must commit silently.
    writeFileSync(join(dir, "f.txt"), "x");
    git(dir, "add", "f.txt");
    git(dir, "commit", "-qm", "ok");
    expect(run().stdout).toMatch(/already installed/);
    writeFileSync(join(dir, ".git/hooks/pre-commit"), "#!/bin/sh\nexit 0\n");
    expect(run().status).toBe(1);
    expect(run("--force").status).toBe(0);
  });
  it("runs the worktree's tracked script when present", () => {
    spawnSync("node", [INSTALL], { cwd: dir, env });
    mkdirSync(join(dir, "scripts/hooks"), { recursive: true });
    writeFileSync(join(dir, "scripts/hooks/pre-commit-scan.mjs"), "process.exit(1)\n");
    git(dir, "add", "-f", "scripts");
    const r = spawnSync("git", ["commit", "-qm", "x"], { cwd: dir, env, encoding: "utf8" });
    expect(r.status).not.toBe(0);
  });
});
