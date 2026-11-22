// Native WKWebView proof of the lesson reader's sections and reading comfort.
// Build with: npm run build && npx tauri build --features proof --config src-tauri/tauri.proof.conf.json
// Usage: node scripts/verify/tauri-lesson-sections-proof.mjs [/absolute/path/to/real-lesson.md]
// A real lesson is copied into a private fixture folder; the original is only read.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const real = process.argv[2];
const binary = resolve(
  "src-tauri/target/release/bundle/macos/Lumen Proof.app/Contents/MacOS/lumen-desktop",
);
const dir = await mkdtemp(resolve("work/lesson-sections-native-"));
process.env.LUMEN_PROOF_DIR = dir;
process.env.LUMEN_PROOF_SINGLE_INSTANCE = "1";
// Its own WebKit store, so another proof's active test cannot lock navigation.
process.env.LUMEN_PROOF_STORE = crypto.randomUUID().replaceAll("-", "");
const { run } = await import("./tauri-driver.mjs");
const folder = join(dir, "lessons");
await mkdir(folder);
const long = join(folder, "Long lesson.md");
const paragraph = "这是一段很长的中文阅读练习，用来检查分段阅读、目录跟踪和恢复位置是否稳定。".repeat(4);
await writeFile(
  long,
  ["# 长课文", "", "说明文字。", ""]
    .concat(
      Array.from({ length: 8 }, (_, i) => [
        `## 第${i + 1}节`,
        "",
        "{{暑假|shǔjià|summer break}}\n",
        ...Array.from({ length: 5 }, () => paragraph + "\n"),
      ]).flat(),
    )
    .join("\n"),
);
const other = join(dir, "other lessons");
await mkdir(other);
const otherLesson = join(other, "Other.md");
await writeFile(otherLesson, "# 另一课\n\n## 第一节\n\n" + paragraph + "\n");
let realCopy;
let realOriginal;
if (real) {
  realOriginal = await readFile(real, "utf8");
  realCopy = join(folder, basename(real));
  await copyFile(real, realCopy);
}

const checks = [];
let app;
const start = (...args) =>
  spawn(binary, args, { stdio: ["ignore", "ignore", "inherit"] });
async function handoff(...args) {
  const [code] = await once(start(...args), "exit");
  assert.equal(code, 0);
  assert.equal(app.exitCode, null, "Original native instance must stay running");
}
async function expect(label, expression) {
  const deadline = Date.now() + 15000;
  let result;
  do {
    assert.equal(app.exitCode, null, "Lumen exited before " + label);
    result = await run(`return (${expression});`, 2000).catch(String);
    if (result === true) {
      checks.push(label);
      console.log("PASS", label);
      return;
    }
    await delay(150);
  } while (Date.now() < deadline);
  const focus = await run(`const mark = document.querySelector("[data-current-paragraph]");
    const other = document.querySelector('.lesson-reader .rich > p:not([data-current-paragraph])');
    return {count: document.querySelectorAll("[data-current-paragraph]").length, focus: !!document.querySelector(".lesson-reader[data-paragraph-focus]"), active: mark && getComputedStyle(mark).opacity, dim: other && getComputedStyle(other).opacity};`).catch(String);
  assert.fail(`${label} returned ${JSON.stringify(result)}; reader state ${JSON.stringify(focus)}`);
}
const act = (script) => run(script + "\nreturn true;");
async function close() {
  const exited = once(app, "exit");
  await act('setTimeout(() => window.__TAURI_INTERNALS__.invoke("desktop_quit"), 200);');
  await exited;
}
const nav = `[...document.querySelectorAll('[aria-label="Lesson sections"] li button')]`;
const currentTitle = `document.querySelector('[aria-label="Lesson sections"] [aria-current="location"]')?.textContent`;
const clickNav = (title) => act(`${nav}.find(b => b.textContent === ${JSON.stringify(title)}).click();`);
const sectionTop = (title) =>
  `document.querySelector('[data-section=${JSON.stringify(title)}]').getBoundingClientRect().top`;
const toolbar = (label) =>
  `[...document.querySelectorAll(".lesson-toolbar button")].find(b => b.textContent === ${JSON.stringify(label)})`;

try {
  app = start("link", folder);
  await expect("cold link opens the fixture folder", 'document.querySelector(".folder-reader-layout") !== null');
  await act('for (const key of ["sections.v1", "one-section", "prefs.v1", "size"]) localStorage.removeItem("lumen.folder-reader." + key);');

  if (realCopy) {
    const headings = realOriginal.split("\n").filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim());
    await handoff("open", realCopy);
    await expect(
      `real lesson lists its ${headings.length} ## headings in the side list`,
      `${JSON.stringify(headings)}.every(h => ${nav}.some(b => b.textContent === h))`,
    );
    await clickNav(headings[2]);
    await expect(
      "choosing a heading moves to that section and marks it current",
      `${currentTitle} === ${JSON.stringify(headings[2])} && ${sectionTop(headings[2])} >= -2 && ${sectionTop(headings[2])} < innerHeight * 0.6`,
    );
    await act(`document.querySelector('[data-section=${JSON.stringify(headings[0])}] .lesson-section-heading button').click();`);
    await expect(
      "a section collapses from its heading",
      `document.querySelector('[data-section=${JSON.stringify(headings[0])}] .lesson-section-heading button').getAttribute("aria-expanded") === "false" &&
       document.querySelector('[data-section=${JSON.stringify(headings[0])}] .lesson-section-body').offsetHeight === 0`,
    );
    await expect(
      "the real lesson's hover glosses still render inside sections",
      `document.querySelectorAll('.lesson-section [data-reading-source="annotation"]').length > 0`,
    );
  }

  await handoff("open", long);
  await expect("long lesson lists 9 entries", `${nav}.length === 9`);
  await expect("authored word glosses render inside sections",
    `!!document.querySelector('.lesson-section [data-reading-source="annotation"]')`);
  const firstHeading = `document.querySelector('[data-section="第1节"] .lesson-section-heading button')`;
  await act(`${firstHeading}.click();`);
  await expect("a lesson section folds", `${firstHeading}.getAttribute("aria-expanded") === "false" && !document.querySelector('[data-section="第1节"] .lesson-section-body').offsetHeight`);
  await act(`${firstHeading}.click();`);
  await act(`document.querySelector('[data-section="第6节"]').scrollIntoView({ block: "start" });`);
  await expect("scrolling moves the current marker to the visible section", `${currentTitle} === "第6节"`);
  await close();

  app = start();
  await expect(
    "a cold relaunch resumes the last lesson at the last section",
    `${currentTitle} === "第6节" && Math.abs(${sectionTop("第6节")}) < 60`,
  );
  await act(`document.querySelector(".lesson-display").open = true; ${toolbar("One section at a time")}.click(); document.querySelector(".lesson-display").open = false;`);
  await expect(
    "one-section mode shows only the current section",
    `document.querySelectorAll(".lesson-section").length === 1 && !!document.querySelector('[data-section="第6节"]')`,
  );
  await act(`[...document.querySelectorAll(".lesson-section-steps button")].find(b => b.textContent === "Next section").click();`);
  await expect(
    "Next section steps forward",
    `${currentTitle} === "第7节" && !!document.querySelector('[data-section="第7节"]') && document.querySelectorAll(".lesson-section").length === 1`,
  );
  await close();

  app = start();
  await expect(
    "one-section mode and the section survive a relaunch",
    `document.querySelectorAll(".lesson-section").length === 1 && ${currentTitle} === "第7节"`,
  );
  await act(`document.querySelector(".lesson-display").open = true; ${toolbar("One section at a time")}.click(); document.querySelector(".lesson-display").open = false;`);
  await expect("continuous mode returns", `document.querySelectorAll(".lesson-section").length === 8`);

  // Reading comfort.
  const text = `document.querySelector(".lesson-page-text")`;
  const measure = await run(`
    const t = ${text}; const size = parseFloat(getComputedStyle(t).fontSize);
    return { size, ems: t.getBoundingClientRect().width / size, lineHeight: parseFloat(getComputedStyle(t.querySelector(".rich")).lineHeight) / size };
  `);
  assert.ok(measure.ems <= 34.05, JSON.stringify(measure));
  assert.ok(Math.abs(measure.lineHeight - 1.9) < 0.02, JSON.stringify(measure));
  checks.push(`Chinese text is at most 34 characters wide (${measure.ems.toFixed(1)} em) with line height ${measure.lineHeight.toFixed(2)}`);
  console.log("PASS", checks.at(-1));
  const setTheme = (value) =>
    act(`const s = document.querySelector(".lesson-theme select");
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, ${JSON.stringify(value)});
      s.dispatchEvent(new Event("change", { bubbles: true }));`);
  const colors = `(() => { const a = getComputedStyle(document.querySelector(".lesson-reader")); return a.color + " on " + a.backgroundColor; })()`;
  await act(`document.querySelector(".lesson-display").open = true;`);
  await setTheme("dark");
  await expect("dark theme is warm off-white on dark gray", `${colors} === "rgb(228, 220, 203) on rgb(38, 37, 35)"`);
  await setTheme("sepia");
  await expect("sepia theme is brown ink on cream", `${colors} === "rgb(67, 54, 40) on rgb(244, 234, 213)"`);
  await act(`document.querySelector('[aria-label="Larger reading text"]').click();`);
  await act(`document.querySelector('[aria-label="Larger reading text"]').click();`);
  await expect("size grows to 29 px in this folder", `${text}.style.fontSize === "29px"`);

  await act(`${toolbar("Paragraph focus")}.click();`);
  await expect(
    "paragraph focus keeps one paragraph clear and dims the rest",
    `document.querySelectorAll("[data-current-paragraph]").length === 1 &&
     getComputedStyle(document.querySelector("[data-current-paragraph]")).opacity === "1" &&
     Math.abs(parseFloat(getComputedStyle(document.querySelector('.lesson-reader .rich > p:not([data-current-paragraph])')).opacity) - 0.32) < 0.01`,
  );
  await act(`document.querySelector('[data-section="第3节"] .rich > p').scrollIntoView({ block: "center" });`);
  await delay(400);
  await act(`document.querySelectorAll('[data-section="第3节"] .rich > p')[2].click();`);
  await expect(
    "clicking a paragraph makes it the clear one",
    `document.querySelectorAll('[data-section="第3节"] .rich > p')[2].hasAttribute("data-current-paragraph") && document.querySelectorAll("[data-current-paragraph]").length === 1`,
  );

  await handoff("link", other);
  await handoff("open", otherLesson);
  await expect(
    "another linked folder starts with its own size and the app theme",
    `${text}?.style.fontSize === "25px" && !document.querySelector(".lesson-reader").dataset.readerTheme && !document.querySelector("[data-paragraph-focus]")`,
  );
  for (let i = 0; i < 4; i++) await act(`document.querySelector('[aria-label="Smaller reading text"]').click();`);
  await expect("the smallest size is 18 px", `${text}.style.fontSize === "18px"`);
  // At 18 px the column is wide enough that the 34-character cap must bind.
  await expect(
    "the cap holds Chinese lines to 34 characters when the window is wider",
    `(() => { const t = ${text}; const ems = t.getBoundingClientRect().width / 18;
      const p = t.querySelector(".lesson-section-body .rich > p"); const r = document.createRange();
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let first, n = 0, node;
      outer: while ((node = walker.nextNode())) for (let i = 0; i < node.length; i++) {
        r.setStart(node, i); r.setEnd(node, i + 1); const top = r.getBoundingClientRect().top;
        if (first === undefined) first = top; else if (top > first + 2) break outer; n++; }
      window.__lineChars = n; return ems > 33.5 && ems <= 34.05 && n >= 28 && n <= 34; })()`,
  );
  console.log("  first line holds", await run("return window.__lineChars;"), "characters (2 em indent included)");
  await act(`document.querySelector(".lesson-display").open = true;`);
  await setTheme("dark");
  await handoff("link", folder);
  await handoff("open", long);
  await expect(
    "returning to the first folder restores its sepia theme, 29 px size and paragraph focus",
    `${text}?.style.fontSize === "29px" && document.querySelector(".lesson-reader").dataset.readerTheme === "sepia" && !!document.querySelector("[data-paragraph-focus]")`,
  );
  await close();

  app = start();
  await expect(
    "folder preferences survive a cold relaunch",
    `${text}?.style.fontSize === "29px" && document.querySelector(".lesson-reader").dataset.readerTheme === "sepia"`,
  );
  await close();

  if (real) assert.equal(await readFile(real, "utf8"), realOriginal);
  await writeFile(
    join(dir, "verification.json"),
    JSON.stringify({ checks, realLesson: real ? basename(real) : null, originalUnchanged: !!real }, null, 2) + "\n",
  );
  console.log("Receipt:", join(dir, "verification.json"));
} finally {
  if (app?.exitCode === null && app.signalCode === null) app.kill();
}
