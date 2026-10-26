// Batch definitions and the runner. Reads sources read-only; writes only under `out`.
import fs from "node:fs";
import path from "node:path";
import { batchIdFor, cleanMd, parseCitation, stable, parsePages } from "./common.mjs";
import { parseAlbert } from "./albert.mjs";
import { parseExamProse } from "./exam1.mjs";
import { parseScenarios } from "./scenarios.mjs";
import { parseStems } from "./stems.mjs";
import { parseAnkiSuspended } from "./anki.mjs";
import { albertToSpec, examToSpec, makeItem, scenarioToSpec } from "./convert.mjs";

const EXAM_REL = "02_Skills_Learning/Courses/EMT/EMT_Exam_Bank.md";
const PRACTICE_REL = "02_Skills_Learning/Courses/EMT/EMT_Ch1_7_Practice_Bank.md";
const STEMS_REL = "Archive/2026-08_EMT_Chapter_Stems";
const ANKI_REL = "02_Skills_Learning/Anki/EMT_Anki_Capture.md";
const UNIT1_REL = "emt-unit-1/ems-authority-and-direction_bank.md";

const countBy = (xs, f) => {
  const o = {};
  for (const x of xs) o[f(x)] = (o[f(x)] ?? 0) + 1;
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
};

// Slice a markdown file between a start heading and the next heading of the same or higher level.
export function sliceSection(text, startRe) {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => startRe.test(l));
  if (i < 0) return "";
  const level = /^(#+)/.exec(lines[i])[1].length;
  let j = i + 1;
  while (j < lines.length) {
    const m = /^(#+)\s/.exec(lines[j]);
    if (m && m[1].length <= level) break;
    j++;
  }
  return lines.slice(i, j).join("\n");
}

const chapterFromObjective = (s) => {
  const m = /\bch\s?(\d{1,2})\b/i.exec(s ?? "");
  return m ? Number(m[1]) : undefined;
};

function finish(def, bytes, specs, skips, ctxExtra, perFile) {
  const batchId = batchIdFor(def.slug, bytes);
  const ctx = { batchId, file: def.rel, sourceTitle: path.basename(def.rel), ...ctxExtra };
  const items = [];
  const skipped = [...skips];
  let virginiaCount = 0;
  for (const spec of specs) {
    const r = makeItem(ctx, spec);
    if (r.skipped) skipped.push(r.skipped);
    else {
      items.push(r.item);
      if (r.virginia) virginiaCount++;
    }
  }
  return {
    kind: "choice-draft",
    batchId,
    slug: def.slug,
    sourceFile: def.rel,
    body: {
      id: batchId,
      title: `EMT import · ${def.label}`,
      items,
      updated: 0,
    },
    items: items.length,
    byFormat: countBy(items, (i) => i.format),
    skipped,
    virginiaFlagged: virginiaCount,
    ...perFile,
  };
}

function loadSource(root, rel, missing) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) {
    missing.push({ file: rel, reason: "file not found" });
    return null;
  }
  const bytes = fs.readFileSync(abs);
  return { abs, bytes, text: bytes.toString("utf8") };
}

export function buildExam1(src, def, retrieved) {
  const parsed = parseExamProse(sliceSection(src.text, /^#\s+Exam 1: /) + "\n" + sliceSection(src.text, /^#\s+Exam 1 answer key/));
  const order = parsed.items.map((i) => i.label);
  const skips = [];
  const specs = [];
  for (const it of parsed.items) {
    const r = examToSpec(it, parsed.sections[it.section], parsed.keys[it.label], {
      labelPrefix: "Exam 1",
      target: "both",
      dTarget: "course-final",
      indexOf: (l) => order.indexOf(l) + 1,
    });
    if (r.skip) skips.push(r.skip);
    else specs.push(r.spec);
  }
  return finish(def, src.bytes, specs, skips, { retrieved }, {});
}

export function buildQuiz(src, def, retrieved, opts) {
  const text = opts.slice ? sliceSection(src.text, opts.slice) : src.text;
  const blocks = parseAlbert(text);
  const specs = [];
  const skips = [];
  for (const b of blocks) {
    const r = albertToSpec(b, {
      labelPrefix: opts.labelPrefix,
      target: opts.target,
      perBlock: (blk) => {
        const out = {};
        const ch = chapterFromObjective(blk.tags.OBJECTIVE);
        if (ch !== undefined) out.aaosChapter = ch;
        if (opts.srcTable && blk.tags.SRC) {
          const id = blk.tags.SRC.split(/\s+/)[0];
          const t = opts.srcTable[id];
          const c = parseCitation(blk.tags.SRC);
          const tc = chapterFromObjective(t);
          if (tc !== undefined) out.aaosChapter = tc;
          if (c.aaosPages) out.aaosPages = c.aaosPages;
          out.citation = cleanMd(blk.tags.SRC);
        }
        return out;
      },
    });
    if (r.skip) skips.push(r.skip);
    else specs.push(r.spec);
  }
  return finish(def, src.bytes, specs, skips, { retrieved, edition: opts.edition }, {});
}

export function buildScenarios(src, def, retrieved) {
  const sections = parseScenarios(sliceSection(src.text, /^###\s+Four source-closed additions/));
  const specs = [];
  const skips = [];
  sections.forEach((sc, i) => {
    const r = scenarioToSpec(sc, i + 1, { labelPrefix: "Exam bank", target: "both" });
    if (r.skip) skips.push(r.skip);
    else specs.push(r.spec);
  });
  return finish(def, src.bytes, specs, skips, { retrieved }, {});
}

export function buildSeeds(def, bytes, prompts, note) {
  const batchId = batchIdFor(def.slug, bytes);
  return {
    kind: "prompt-seeds",
    batchId,
    slug: def.slug,
    sourceFile: def.rel,
    body: {
      batchId,
      kind: "prompt-seeds",
      note: "agent model answers are not evidence of what the learner knew",
      prompts,
    },
    items: prompts.length,
    byFormat: {},
    skipped: [],
    virginiaFlagged: prompts.filter((p) => p.virginiaFlag).length,
    ...(note ? { note } : {}),
  };
}

export function parseSourcesTable(text) {
  const out = {};
  const sec = sliceSection(text, /^##\s+SOURCES/);
  for (const l of sec.split(/\r?\n/)) {
    const m = /^(src-\d+)\s*\|\s*(.+)$/.exec(l);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export function planBatches({ vault, itembank, itembankCourses }) {
  const emtDir = fs.existsSync(path.join(vault, "EMT")) ? "EMT" : null;
  const exam = emtDir ? `EMT/EMT_Exam_Bank.md` : EXAM_REL;
  const practice = emtDir ? `EMT/EMT_Ch1_7_Practice_Bank.md` : PRACTICE_REL;
  const plan = [
    { slug: "exam1", root: vault, rel: exam, label: "Exam 1", run: "exam1" },
    { slug: "quiz-c1b", root: vault, rel: exam, label: "Quiz C1-B", run: "quiz-c1b" },
    { slug: "e2-scenarios", root: vault, rel: exam, label: "Exam 2 scenarios E2-1..E2-4", run: "scenarios" },
    { slug: "ch1-7-practice", root: vault, rel: practice, label: "Ch 1-7 practice bank", run: "practice" },
    { slug: "unit1-authority", root: itembankCourses, rel: UNIT1_REL, label: "Unit 1 authority and direction", run: "unit1" },
  ];
  for (let c = 1; c <= 9; c++) {
    const nn = String(c).padStart(2, "0");
    plan.push({
      slug: `stems-ch${nn}`,
      root: vault,
      rel: `${STEMS_REL}/ch${nn}_stems.md`,
      label: `Chapter ${c} stems (seeds)`,
      run: "stems",
      chapter: c,
    });
  }
  plan.push({ slug: "anki-future-itembank", root: vault, rel: ANKI_REL, label: "Suspended Anki question notes (seeds)", run: "anki" });
  return plan;
}

export function matchesOnly(slug, only) {
  if (!only?.length) return true;
  return only.some((o) => slug === o || slug.startsWith(o));
}

/** Build every planned batch in memory. Returns { batches, missing }. */
export function buildAll(opts) {
  const { retrieved, only } = opts;
  const plan = planBatches(opts).filter((d) => matchesOnly(d.slug, only));
  const batches = [];
  const missing = [];
  for (const def of plan) {
    const src = loadSource(def.root, def.rel, missing);
    if (!src) continue;
    const r = retrievedFor(opts, def, src.bytes, retrieved);
    switch (def.run) {
      case "exam1":
        batches.push(buildExam1(src, def, r));
        break;
      case "quiz-c1b":
        batches.push(buildQuiz(src, def, r, { slice: /^##\s+Quiz C1-B/, labelPrefix: "Quiz C1-B", target: "both" }));
        break;
      case "scenarios":
        batches.push(buildScenarios(src, def, r));
        break;
      case "practice":
        batches.push(buildQuiz(src, def, r, { labelPrefix: "Ch1-7 practice", target: "both" }));
        break;
      case "unit1":
        batches.push(
          buildQuiz(src, def, r, {
            labelPrefix: "Unit 1",
            target: "course-final",
            srcTable: parseSourcesTable(src.text),
          }),
        );
        break;
      case "stems":
        batches.push(
          buildSeeds(def, src.bytes, parseStems(src.text, `ch${def.chapter}`)),
        );
        break;
      case "anki": {
        batches.push(
          buildSeeds(def, src.bytes, parseAnkiSuspended(src.text), "parsed from the capture doc's text blocks; no Anki collection was opened"),
        );
        break;
      }
    }
  }
  return { batches, missing };
}

// Re-running should not change bytes: reuse the retrieval date already written for this batch.
function retrievedFor(opts, def, bytes, fallback) {
  const id = batchIdFor(def.slug, bytes);
  const file = path.join(opts.out ?? "", `${id}.draft.json`);
  try {
    const prev = JSON.parse(fs.readFileSync(file, "utf8"));
    const d = prev.items?.[0]?.meta?.audit?.provenance?.retrieved;
    if (d) return d;
  } catch {}
  return fallback;
}

export function renderReport(manifest) {
  const L = ["# EMT import report", "", "Counts only. No question text.", ""];
  L.push(`Scope: ${manifest.only?.length ? "only " + manifest.only.join(", ") : "all batches"}`, "");
  L.push("| batch | kind | items | formats | skipped | Virginia flagged |", "|---|---|---|---|---|---|");
  for (const b of manifest.batches)
    L.push(
      `| ${b.batchId} | ${b.kind} | ${b.itemCount} | ${Object.entries(b.countsByFormat).map(([k, v]) => `${k} ${v}`).join(", ") || "-"} | ${b.skipped.length} | ${b.virginiaFlagged} |`,
    );
  const total = manifest.batches.reduce((n, b) => n + (b.kind === "choice-draft" ? b.itemCount : 0), 0);
  const seeds = manifest.batches.reduce((n, b) => n + (b.kind === "prompt-seeds" ? b.itemCount : 0), 0);
  L.push("", `Choice drafts: ${total}. Prompt seeds: ${seeds}.`, "");
  if (manifest.missing.length) {
    L.push("Missing sources:");
    for (const m of manifest.missing) L.push(`- ${m.file}: ${m.reason}`);
    L.push("");
  }
  const sk = manifest.batches.flatMap((b) => b.skipped.map((s) => `- ${b.batchId} ${s.label}: ${s.reason}`));
  if (sk.length) L.push("Skipped items:", ...sk, "");
  if (manifest.notes?.length) L.push("Notes:", ...manifest.notes.map((n) => `- ${n}`), "");
  L.push("All items are status draft with an agent-written key. Nothing here is a verified key.", "");
  return L.join("\n");
}

export function runImport(opts) {
  const { out, dryRun } = opts;
  const { batches, missing } = buildAll(opts);
  const manifest = {
    only: opts.only ?? [],
    batches: batches.map((b) => ({
      batchId: b.batchId,
      kind: b.kind,
      sourceFile: b.sourceFile,
      outputFile: `${b.batchId}.${b.kind === "choice-draft" ? "draft" : "seeds"}.json`,
      itemCount: b.items,
      countsByFormat: b.byFormat,
      skipped: b.skipped,
      virginiaFlagged: b.virginiaFlagged,
      ...(b.note ? { note: b.note } : {}),
    })),
    missing,
    notes: opts.notes ?? [],
  };
  const files = batches.map((b) => ({ name: manifest.batches.find((m) => m.batchId === b.batchId).outputFile, content: stable(b.body) }));
  files.push({ name: "manifest.json", content: stable(manifest) });
  files.push({ name: "REPORT.md", content: renderReport(manifest) });
  if (!dryRun) {
    fs.mkdirSync(out, { recursive: true });
    for (const f of files) {
      const p = path.join(out, f.name);
      if (fs.existsSync(p) && fs.readFileSync(p, "utf8") === f.content) continue;
      fs.writeFileSync(p, f.content);
    }
  }
  return { manifest, files, batches };
}
