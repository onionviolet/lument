// Isolated synthetic proof: --outDir work/<isolated-build> [--capture-before]. Dedicated port5238.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";
const outDir = resolve(
  process.argv[2] === "--outDir" ? process.argv[3] : "dist",
);
const beforeOnly = process.argv[4] === "--capture-before";
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/emt-evidence-proof-"));
const report = { outDir, output, beforeOnly, checks: [], errors: [] };
const port = 5238,
  origin = `http://127.0.0.1:${port}`;
let server, browser, page;
const pass = (s) => {
  report.checks.push(s);
  console.log("PASS", s);
};
async function saved(p) {
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
}
async function snapshot(p) {
  await saved(p);
  return p.evaluate("(async()=>{" + snapshotScript + "})()");
}
async function emt(p) {
  await openSidebarPage(p, "Practice quizzes");
  await p
    .getByRole("combobox", { name: "Practice target", exact: true })
    .selectOption("emt");
}
async function fresh() {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
    serviceWorkers: "block",
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => report.errors.push(e.message));
  await p.goto(origin);
  await saved(p);
  return { ctx, p };
}
async function restore(p, file) {
  await openSidebarPage(p, "Settings & backup");
  await p.locator("input[type=file]").setInputFiles(file);
  await p
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved(p);
}
try {
  const reservation = createServer().listen(port, "127.0.0.1");
  await once(reservation, "listening");
  await new Promise((done) => reservation.close(done));
  server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
      "--outDir",
      outDir,
    ],
    { stdio: "ignore", windowsHide: true },
  );
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Isolated preview exited");
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    await delay(100);
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const empty = await fresh();
  page = empty.p;
  await emt(page);
  if (!beforeOnly) {
    const startTab = page.getByRole("tab", { name: "Start", exact: true });
    await startTab.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(
      page.getByRole("tabpanel", { name: "Evidence", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Home");
    await expect(startTab).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("tab", { name: "Coverage", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(
      page.getByRole("tab", { name: "Evidence", exact: true }),
    ).toBeFocused();
    pass(
      "keyboard arrows, Home and End select and focus the named EMT report panel",
    );
  }
  await page.getByRole("tab", { name: "Evidence", exact: true }).click();
  await page.screenshot({
    path: join(output, "empty-evidence.png"),
    fullPage: true,
  });
  if (!beforeOnly) {
    await expect(
      page
        .getByRole("region", { name: "Evidence", exact: true })
        .getByRole("heading", {
          name: "Prepare your EMT questions",
          exact: true,
        }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Evidence", exact: true })
        .getByRole("table"),
    ).toHaveCount(0);
    await page
      .getByRole("region", { name: "Evidence", exact: true })
      .getByRole("button", {
        name: "Create or review EMT questions",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("heading", { name: "Question collections", exact: true }),
    ).toBeVisible();
    await emt(page);
  }
  await page.getByRole("tab", { name: "Coverage", exact: true }).click();
  await page.screenshot({
    path: join(output, "empty-coverage.png"),
    fullPage: true,
  });
  if (beforeOnly) {
    pass("captured current empty Evidence and Coverage before implementation");
    report.result = "passed";
  } else {
    await expect(
      page
        .getByRole("region", { name: "Coverage", exact: true })
        .getByRole("table"),
    ).toHaveCount(0);
    pass(
      "empty EMT evidence and coverage lead to question preparation with no blank tables",
    );
    await empty.ctx.close();
    page = undefined;
    const fixtureBuild = await build({
      stdin: {
        contents: `
import { blank } from "./model";
import {
  newItem,
  startRun,
  answerRun,
  checkPractice,
  submitRun,
} from "./assessment";
let w = blank();
const source = {
  id: "emt-evidence-source",
  revision: "r",
  title: "SYNTHETIC EMT source",
  excerpt: "Alpha is correct; Beta is a distractor.",
};
w.sources = [
  {
    id: source.id,
    title: source.title,
    kind: "text",
    author: "Synthetic",
    location: "synthetic",
    current: "r",
    missing: false,
    revisions: [
      {
        id: "r",
        text: source.excerpt,
        original: source.excerpt,
        name: "synthetic.txt",
        created: 1,
        modified: 1,
      },
    ],
  },
];
const items = Array.from({ length: 7 }, (_, i) => ({
  ...newItem(source),
  id: "emt-evidence-q" + i,
  prompt: "SYNTHETIC EMT question " + i,
  options: [
    { id: "a", text: "Alpha", rationale: "The source supports Alpha." },
    { id: "b", text: "Beta", rationale: "This is the distractor." },
  ],
  key: ["a"],
  meta: {
    status: i === 4 ? "draft" : "reviewed",
    keyOrigin: "learner",
    nremtDomain: i < 3 ? "operations" : "primary-assessment",
    aaosChapter: 3,
    mentalAction: "branch selection",
    target: "nremt",
    ...(i === 5 ? { jurisdiction: "virginia" } : {}),
  },
}));
delete items[6].meta.nremtDomain;
w.questionCollections = [
  {
    id: "emt-evidence-collection",
    title: "SYNTHETIC EMT library",
    items,
    updated: 1,
  },
];
const untried = structuredClone(w);
for (const [i, response] of [
  [0, "b"],
  [3, "a"],
]) {
  w = startRun(w, w.questionCollections[0], "practice", [items[i]]);
  const r = w.assessmentRuns.at(-1);
  w = answerRun(w, r.id, items[i].id, [response]);
  w = checkPractice(w, r.id, items[i].id);
  w = submitRun(w, r.id);
}
export { w, untried };
`,
        resolveDir: resolve("src"),
        loader: "ts",
      },
      bundle: true,
      platform: "node",
      format: "esm",
      write: false,
    });
    const fixture = await import(
      "data:text/javascript;base64," +
        Buffer.from(fixtureBuild.outputFiles[0].text).toString("base64")
    );
    for (const [name, w] of [
      ["ready", fixture.untried],
      ["history", fixture.w],
    ])
      await writeFile(
        join(output, name + ".json"),
        JSON.stringify({ format: "lumen-backup", version: 1, workspace: w }),
      );
    const ready = await fresh();
    page = ready.p;
    await restore(page, join(output, "ready.json"));
    await emt(page);
    await page
      .getByRole("combobox", { name: "Quiz domain", exact: true })
      .selectOption("virginia");
    await page
      .getByRole("combobox", { name: "Which questions", exact: true })
      .selectOption("correct");
    await page
      .getByRole("checkbox", { name: "Starred only", exact: true })
      .check();
    await page
      .getByRole("spinbutton", { name: "Quiz length", exact: true })
      .fill("200");
    await page.getByRole("tab", { name: "Evidence", exact: true }).click();
    const evidence = page.getByRole("region", {
      name: "Evidence",
      exact: true,
    });
    await expect(
      evidence.getByRole("heading", {
        name: "Try your first EMT questions",
        exact: true,
      }),
    ).toBeVisible();
    await expect(evidence).toContainText(
      "4 reviewed NREMT questions are ready",
    );
    const prior = await snapshot(page);
    await evidence
      .getByRole("button", {
        name: "Choose reviewed EMT questions",
        exact: true,
      })
      .focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Quick quiz", exact: true }),
    ).toBeFocused();
    await expect(
      page.getByRole("combobox", { name: "Quiz domain", exact: true }),
    ).toHaveValue("all");
    await expect(
      page.getByRole("combobox", { name: "Which questions", exact: true }),
    ).toHaveValue("any");
    await expect(
      page.getByRole("checkbox", { name: "Starred only", exact: true }),
    ).not.toBeChecked();
    await expect(
      page.getByRole("spinbutton", { name: "Quiz length", exact: true }),
    ).toHaveValue("10");
    await expect(
      page.getByRole("status", { name: "Exam builder preview", exact: true }),
    ).toContainText("4 of 10");
    await expect(
      page.getByRole("button", { name: "Start quiz", exact: true }),
    ).toBeEnabled();
    assert.deepEqual((await snapshot(page)).workspace, prior.workspace);
    pass(
      "first-evidence action clears stale selection filters, focuses a workable reviewed chooser and leaves data unchanged",
    );
    await page.getByRole("button", { name: "Start quiz", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Question 1 of 4" }),
    ).toBeVisible();
    await ready.ctx.close();
    page = undefined;
    const history = await fresh();
    page = history.p;
    await restore(page, join(output, "history.json"));
    await emt(page);
    const baseline = await snapshot(page);
    await page.getByRole("tab", { name: "Evidence", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Evidence", exact: true }),
    ).toContainText("1 of 2 checked responses correct");
    await expect(
      page.getByRole("region", { name: "Evidence", exact: true }),
    ).toContainText("Next available topic: Operations");
    await expect(
      page
        .getByRole("region", { name: "Evidence", exact: true })
        .getByRole("table"),
    ).toHaveCount(0);
    await page.screenshot({
      path: join(output, "populated-evidence.png"),
      fullPage: true,
    });
    await page
      .getByText("Detailed evidence and CSV reports", { exact: true })
      .click();
    await expect(
      page.getByRole("table", { name: "By NREMT domain", exact: true }),
    ).toBeVisible();
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", {
        name: "Download chapter report (CSV)",
        exact: true,
      })
      .click();
    const csv = await download;
    assert.ok(csv.suggestedFilename().endsWith(".csv"));
    await page.getByText("Question option audit", { exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: "Single-learner option counts",
        exact: true,
      }),
    ).toBeVisible();
    const audit = page.getByRole("region", { name: "Choice question audit" });
    await audit.getByRole("searchbox").fill("question 0");
    await expect(audit.getByRole("status")).toHaveText("Questions 1 to 1 of 1");
    await audit.locator("summary").click();
    await expect(audit).toContainText("Beta · selected on 1 of 1");
    await expect(audit).toContainText("Alpha (keyed) · selected on 0 of 1");
    await audit.getByRole("searchbox").fill("absent");
    await expect(audit.getByRole("status")).toContainText(
      "No question prompts match",
    );
    await audit.getByRole("searchbox").fill("");
    pass(
      "choice audit searches all matching attempts and shows personal selections for keyed and wrong options",
    );
    pass(
      "low-history evidence leads with own counts and a current missed topic while full reports, CSV and optional audit remain available",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Evidence page overflows390px",
    );
    await page
      .getByRole("button", { name: "Choose Operations questions", exact: true })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Quiz domain", exact: true }),
    ).toHaveValue("operations");
    await expect(
      page.getByRole("combobox", { name: "Which questions", exact: true }),
    ).toHaveValue("missed");
    await expect(
      page.getByRole("button", { name: "Start quiz", exact: true }),
    ).toBeEnabled();
    await page.getByRole("tab", { name: "Coverage", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Coverage", exact: true }),
    ).toContainText("4 reviewed NREMT questions ready");
    await page
      .getByText("Full blueprint and format counts", { exact: true })
      .focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("table", { name: "NREMT domains", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Coverage", exact: true }),
    ).toContainText("Virginia (outside NREMT)");
    const scrollReport = page.getByRole("region", {
      name: "Full NREMT blueprint counts",
      exact: true,
    });
    await scrollReport.focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => scrollReport.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Coverage page overflows390px",
    );
    await page.screenshot({
      path: join(output, "coverage-phone.png"),
      fullPage: true,
    });
    assert.deepEqual((await snapshot(page)).workspace, baseline.workspace);
    assert.deepEqual(report.errors, []);
    pass(
      "coverage retains complete separated blueprint counts; keyboard actions and390px scroll regions preserve existing scores and history",
    );
    report.result = "passed";
  }
} catch (error) {
  report.result = "failed";
  report.error = { message: error.message, stack: error.stack };
  if (page && !page.isClosed())
    report.page = await page
      .evaluate(() => ({
        hash: location.hash,
        text: document.body.innerText.slice(0, 5500),
      }))
      .catch(String);
  throw error;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log("Evidence retained in " + output);
}
