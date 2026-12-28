// Build with npm run build && npx tauri build --features proof --config src-tauri/tauri.proof.conf.json
// Pass the absolute path to L18. The live-reload test writes only a private fixture copy.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  symlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const lesson = await realpath(process.argv[2] || "");
assert.match(basename(lesson), /^L18.*\.md$/);
const binary = resolve(
  "src-tauri/target/release/bundle/macos/Lumen Proof.app/Contents/MacOS/lumen-desktop",
);
const dir = await mkdtemp(resolve("work/folder-reader-native-"));
process.env.LUMEN_PROOF_DIR = dir;
process.env.LUMEN_PROOF_SINGLE_INSTANCE = "1";
const { run } = await import("./tauri-driver.mjs");
const folder = join(dir, "fixture");
await mkdir(folder);
const original = await readFile(lesson, "utf8");
const fixture = join(folder, basename(lesson));
const alternate = join(folder, "Second lesson.md");
const outside = join(dir, "Outside lesson.md");
await writeFile(fixture, original);
await writeFile(
  alternate,
  "# Second lesson\n\nSecond lesson for warm handoff.\n",
);
await writeFile(outside, "# Outside lesson\n");
await symlink(outside, join(folder, "escape.md"));

const checks = [];
let app;
const start = (...args) =>
  spawn(binary, args, { stdio: ["ignore", "ignore", "inherit"] });
async function handoff(...args) {
  const client = start(...args);
  const [exit, signal] = await once(client, "exit");
  assert.equal(signal, null);
  assert.equal(exit, 0);
  assert.equal(
    app.exitCode,
    null,
    "Original native instance must stay running",
  );
}
async function expect(label, expression) {
  const deadline = Date.now() + 15000;
  let result;
  do {
    assert.equal(app.exitCode, null, "Lumen exited before " + label);
    result = await run(`return (${expression});`, 2000).catch((error) =>
      String(error),
    );
    if (result === true) {
      checks.push(label);
      console.log("PASS", label);
      return;
    }
    await delay(150);
  } while (Date.now() < deadline);
  assert.fail(`${label} returned ${result}`);
}
async function close() {
  const exited = once(app, "exit");
  await run(
    'setTimeout(() => window.__TAURI_INTERNALS__.invoke("desktop_quit"), 200); return true;',
  );
  const [exit, signal] = await Promise.race([
    exited,
    delay(5000, [null, "timeout"], { ref: false }),
  ]);
  assert.equal(signal, null);
  assert.equal(exit, 0);
}

const readerVisible =
  'document.querySelector("[aria-label=\\\"Open lesson\\\"]")';
const l18Gloss = `Array.from(${readerVisible}?.querySelectorAll('[data-reading-source="annotation"]') || []).some(el => el.textContent === "暑假" && el.dataset.pinyin.includes("shǔjià\\nsummer vacation"))`;
try {
  app = start("link", dirname(lesson));
  await expect(
    "cold link opens the lesson folder",
    'document.querySelector(".folder-reader-layout") !== null',
  );
  await run(
    'localStorage.removeItem("lumen.folder-reader.size"); localStorage.removeItem("lumen.folder-reader.prefs.v1"); return true;',
  );
  await close();

  app = start("open", lesson);
  await expect(
    "cold command opens the actual L18 with its authored gloss",
    l18Gloss,
  );
  await expect(
    "L18 opens in the centered reading layout with files tucked away",
    `
    getComputedStyle(document.querySelector("#linked-lesson-files")).display === "none" &&
    getComputedStyle(document.querySelector(".lesson-page-text")).fontSize === "25px" &&
    getComputedStyle(${readerVisible}.querySelector(".rich")).fontFamily.includes("Songti SC")
  `,
  );
  await run(
    `document.querySelector('[aria-label="Larger reading text"]').click(); return true;`,
  );
  await expect(
    "reading size adjusts in place",
    'getComputedStyle(document.querySelector(".lesson-page-text")).fontSize === "27px"',
  );
  await run(
    `Array.from(document.querySelectorAll(".lesson-toolbar button")).find(b => b.textContent === "Focus view").click(); return true;`,
  );
  await expect(
    "focus view clears workspace chrome",
    'getComputedStyle(document.querySelector("#workspace-side")).display === "none"',
  );
  await run(
    `window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); return true;`,
  );
  await expect(
    "Escape restores workspace navigation",
    'getComputedStyle(document.querySelector("#workspace-side")).display !== "none"',
  );
  await handoff("link", folder);
  await expect(
    "warm folder link preserves the original instance",
    `document.querySelector(".folder-reader .page-top p")?.textContent === ${JSON.stringify(folder)}`,
  );
  await handoff("open", alternate);
  await expect(
    "warm command changes the selected lesson",
    `${readerVisible}?.querySelector("h1")?.textContent === "Second lesson"`,
  );
  await handoff("open", fixture);
  await expect("warm command opens L18 with its authored gloss", l18Gloss);

  const edited = original.replace(
    "|summer vacation}}",
    "|summer break (proof)}}",
  );
  assert.notEqual(edited, original);
  await writeFile(fixture + ".tmp", edited);
  await rename(fixture + ".tmp", fixture);
  await expect(
    "atomic edit refreshes the rendered gloss",
    `${readerVisible}?.querySelector('[data-pinyin*="summer break (proof)"]') !== null && !!${readerVisible}`,
  );

  await rename(fixture, fixture + ".moved");
  await expect(
    "missing lesson offers a readable recovery state",
    `${readerVisible}?.querySelector('[role="alert"]')?.textContent.includes("Choose another file")`,
  );
  await rename(fixture + ".moved", fixture);
  await expect(
    "restoring the file resumes reading",
    `!!${readerVisible}?.querySelector('[data-pinyin*="summer break (proof)"]')`,
  );
  const denied = await run(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    const paths = ["../Outside lesson.md", "escape.md"];
    return Promise.all(paths.map(path => invoke("reader_read", { path }).then(() => false, () => true)));
  `);
  assert.deepEqual(denied, [true, true]);
  checks.push("parent traversal and symlink escape denied");
  console.log("PASS", checks.at(-1));

  await handoff("link", dirname(lesson));
  await expect(
    "warm relink returns to the actual lesson folder",
    `document.querySelector(".folder-reader .page-top p")?.textContent === ${JSON.stringify(dirname(lesson))}`,
  );
  await handoff("open", lesson);
  await expect("warm command reopens the actual L18", l18Gloss);
  await close();

  app = start();
  await expect("plain cold relaunch resumes the actual L18", l18Gloss);
  await expect(
    "reading size survives a cold relaunch",
    'getComputedStyle(document.querySelector(".lesson-page-text")).fontSize === "27px"',
  );
  await close();
  assert.equal(await readFile(lesson, "utf8"), original);
  await writeFile(
    join(dir, "verification.json"),
    JSON.stringify({ checks, originalUnchanged: true }, null, 2) + "\n",
  );
  console.log("Receipt:", join(dir, "verification.json"));
} finally {
  if (app?.exitCode === null && app.signalCode === null) app.kill();
}
