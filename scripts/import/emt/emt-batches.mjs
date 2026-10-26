#!/usr/bin/env node
// Usage: node scripts/import/emt/emt-batches.mjs --vault <dir> --itembank <dir>
//          [--itembank-courses <dir>] --out work/emt-import [--dry-run] [--only <slug>]...
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runImport } from "./batches.mjs";
import { assertOutAllowed } from "./safety.mjs";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export function parseArgs(argv) {
  const a = { only: [], dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${k} needs a value`);
      return argv[++i];
    };
    if (k === "--vault") a.vault = v();
    else if (k === "--itembank") a.itembank = v();
    else if (k === "--itembank-courses") a.itembankCourses = v();
    else if (k === "--out") a.out = v();
    else if (k === "--only") a.only.push(...v().split(","));
    else if (k === "--retrieved") a.retrieved = v();
    else if (k === "--dry-run") a.dryRun = true;
    else throw new Error(`Unknown argument ${k}`);
  }
  return a;
}

export function main(argv, repoRoot = REPO_ROOT) {
  const a = parseArgs(argv);
  const home = os.homedir();
  const vault = a.vault ?? path.join(home, "Documents/Claude/Projects/Weibao's Workspace/plans");
  const itembank = a.itembank ?? path.join(home, "code/itembank");
  const itembankCourses = a.itembankCourses ?? path.join(home, "Documents/itembank-courses");
  const out = path.resolve(repoRoot, a.out ?? "work/emt-import");
  assertOutAllowed(out, repoRoot);
  const notes = [];
  if (!fs.existsSync(itembank)) notes.push("itembank checkout not found; nothing was read from it");
  else notes.push("itembank checkout present; it holds code and synthetic fixtures only, so no EMT items were imported from it");
  const retrieved = a.retrieved ?? new Date().toISOString().slice(0, 10);
  const res = runImport({ vault, itembank, itembankCourses, out, dryRun: a.dryRun, only: a.only, retrieved, notes });
  return { ...res, out, dryRun: a.dryRun };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const r = main(process.argv.slice(2));
    for (const b of r.manifest.batches)
      console.log(`${b.batchId}: ${b.itemCount} ${b.kind === "choice-draft" ? "items" : "seeds"}, ${b.skipped.length} skipped`);
    if (r.manifest.missing.length) console.log(`missing sources: ${r.manifest.missing.map((m) => m.file).join(", ")}`);
    console.log(r.dryRun ? "dry run: nothing written" : `wrote ${r.files.length} files to ${r.out}`);
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exit(1);
  }
}
