#!/usr/bin/env node
// Fast pre-commit scan of STAGED changes only (added lines, staged paths, staged sizes).
// BLOCK (exit 1): secrets, .env files, conflict markers, files over 5 MB, .local/ paths,
// learner data or backup files. WARN (exit 0): /Users/<name>/ paths, console.log, debugger,
// new TODO/FIXME. A line containing "pre-commit-scan: allow" is skipped.
// Synthetic fixtures under a fixtures/ folder may be named like backups.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const MAX_BYTES = 5 * 1024 * 1024;
export const ALLOW = "pre-commit-scan: allow";

const SECRET_SHAPES = [
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["API key (sk-)", /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["AWS access key id", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["PEM private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
];
// api_key = "value", "secret": "value", token='value'. Value must look real: 20+ chars, letters and digits.
const GENERIC = /\b(?:api[_-]?key|secret|token|passw(?:or)?d)\b["']?\s*[:=]\s*["']([^"'\s]{20,})["']/i;
const PLACEHOLDER = /(?:example|placeholder|changeme|your[_-]|xxxx|\.\.\.|<[^>]+>|\$\{|process\.env)/i;

const PATH_RULES = [
  [/(^|\/)\.env(\..*)?$/, (p) => !/(^|\/)\.env\.example$/.test(p), "environment file (only .env.example may be committed)"],
  [/(^|\/)\.local\//, () => true, "path under .local/"],
  [/(^|\/)(\.local-data|learner-data|browser-profiles)\//, () => true, "learner data or browser profile folder"],
  [/(^|\/)(IndexedDB|WebKit|Local Storage|Session Storage|Service Worker)\//i, () => true, "browser or WebKit profile data"],
  [/\.(sqlite3?|db|db-wal|db-shm|sqlite-wal|sqlite-shm|leveldb|ldb)$/i, () => true, "database file"],
  [/\.lumen\.zip$/i, fixture, "Lumen backup archive"],
  [/backup[^/]*\.json$/i, fixture, "backup JSON"],
  [/(^|\/)outputs\/[^/]+\.zip$/i, () => true, "outputs archive"],
];
function fixture(p) { return !/(^|\/)fixtures\//.test(p); }

export function scanPath(path) {
  const hits = [];
  for (const [re, applies, why] of PATH_RULES) if (re.test(path) && applies(path)) hits.push({ level: "block", file: path, msg: why });
  return hits;
}

// console.log and debugger are expected in CLI scripts and tests, so they warn only elsewhere.
const NOISY_OK = /(^|\/)scripts\/|\.test\.[cm]?[jt]sx?$/;

export function scanLine(text, file = "") {
  if (text.includes(ALLOW)) return [];
  const out = [];
  for (const [name, re] of SECRET_SHAPES) if (re.test(text)) out.push({ level: "block", msg: `possible secret (${name})` });
  const g = GENERIC.exec(text);
  if (g && /[A-Za-z]/.test(g[1]) && /\d/.test(g[1]) && !PLACEHOLDER.test(g[1])) out.push({ level: "block", msg: "possible secret (credential assignment)" });
  if (/^(<<<<<<<|>>>>>>>) /.test(text) || /^(<<<<<<<|>>>>>>>)$/.test(text) || text === "=======") out.push({ level: "block", msg: "merge conflict marker" });
  if (/\/Users\/[A-Za-z0-9._-]+\//.test(text)) out.push({ level: "warn", msg: "absolute /Users/<name>/ path" });
  if (!NOISY_OK.test(file) && /\bconsole\.log\s*\(|\bdebugger\b\s*;?\s*$/.test(text)) out.push({ level: "warn", msg: "console.log or debugger" });
  if (/\b(TODO|FIXME)\b/.test(text)) out.push({ level: "warn", msg: "new TODO/FIXME" });
  return out;
}

// Parse a unified diff (-U0) into [{file, line, text}] for added lines in text files.
export function addedLines(diff) {
  const rows = [];
  let file = null, line = 0, binary = false;
  for (const l of diff.split("\n")) {
    if (l.startsWith("diff --git ")) { file = null; binary = false; continue; }
    if (l.startsWith("Binary files ") || l.startsWith("GIT binary patch")) { binary = true; continue; }
    if (l.startsWith("+++ ")) { file = l === "+++ /dev/null" ? null : l.slice(6); continue; }
    if (l.startsWith("--- ")) continue;
    const h = /^@@ -\S+ \+(\d+)/.exec(l);
    if (h) { line = Number(h[1]); continue; }
    if (file && !binary && l.startsWith("+")) { rows.push({ file, line, text: l.slice(1) }); line++; }
  }
  return rows;
}

const git = (args, opts = {}) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...opts });

export function scanStaged() {
  const findings = [];
  const names = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]).split("\0").filter(Boolean);
  for (const p of names) {
    findings.push(...scanPath(p));
    let size = 0;
    try { size = Number(git(["cat-file", "-s", `:${p}`]).trim()); } catch { /* unreadable: skip */ }
    if (size > MAX_BYTES) findings.push({ level: "block", file: p, msg: `file is ${(size / 1048576).toFixed(1)} MB (limit 5 MB)` });
  }
  const diff = git(["diff", "--cached", "-U0", "--no-color", "--no-ext-diff", "--diff-filter=ACMR", "--src-prefix=a/", "--dst-prefix=b/"]);
  for (const r of addedLines(diff)) for (const f of scanLine(r.text, r.file)) findings.push({ ...f, file: r.file, line: r.line });
  return findings;
}

function main() {
  const findings = scanStaged();
  for (const f of findings) {
    const where = f.line ? `${f.file}:${f.line}` : f.file;
    (f.level === "block" ? console.error : console.warn)(`pre-commit-scan ${f.level.toUpperCase()} ${where}: ${f.msg}`);
  }
  const blocks = findings.filter((f) => f.level === "block").length;
  if (blocks) {
    console.error(`pre-commit-scan: ${blocks} blocking issue(s). Fix them, or add "${ALLOW}" on a line that is a deliberate false positive.`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
