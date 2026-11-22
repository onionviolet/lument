// Native proof of library organizing: set and note sections, the right-click menu,
// drag to move, and remembered layout, in the desktop WKWebView with a fresh store.
// Drags are synthetic pointer events dispatched in the page, not a physical trackpad.
// Build with: npm run build && npx tauri build --features proof --config src-tauri/tauri.proof.conf.json
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const binary = resolve("src-tauri/target/release/bundle/macos/Lumen Proof.app/Contents/MacOS/lumen-desktop");
const dir = await mkdtemp(resolve("work/organize-native-"));
process.env.LUMEN_PROOF_DIR = dir;
process.env.LUMEN_PROOF_STORE = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const { run } = await import("./tauri-driver.mjs");
const checks = [];
let app;
async function expect(label, expression) {
  const deadline = Date.now() + 15000;
  let result;
  do {
    assert.equal(app.exitCode, null, "Lumen exited before " + label);
    result = await run(`return (${expression});`, 2000).catch(String);
    if (result === true) {
      checks.push(label);
      return console.log("PASS", label);
    }
    await delay(150);
  } while (Date.now() < deadline);
  assert.fail(`${label} returned ${JSON.stringify(result)}`);
}
const act = (script) => run(script + "\nreturn true;");
const byText = (selector, text, scope = "document") =>
  `[...${scope}.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.trim() === ${JSON.stringify(text)})`;
const setInput = (selector, value) =>
  act(`const i = ${selector}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event("input", { bubbles: true }));`);
const stored = (prefix) => `(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); });
  const all = await new Promise((ok) => { const t = db.transaction("objects").objectStore("objects"); const k = t.getAllKeys(); const v = t.getAll(); v.onsuccess = () => ok(k.result.map((key, i) => [key, v.result[i]])); });
  db.close(); return all.filter(([k]) => String(k).startsWith(${JSON.stringify(prefix)})).map(([, v]) => v); })()`;
// Drag the element's title from its center to the center of a drop target: press and
// move, let React render the preview, record what is shown, then release.
async function drag(from, to) {
  await act(`const tile = ${from}; const handle = tile.querySelector("[data-drag-handle]"); const target = ${to}; target.scrollIntoView({ block: "center" });
    const a = handle.getBoundingClientRect(), b = target.getBoundingClientRect();
    const ev = (type, x, y, el) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y }));
    const x0 = a.left + 20, y0 = a.top + a.height / 2, x1 = b.left + b.width / 2, y1 = b.top + b.height / 2;
    ev("pointerdown", x0, y0, handle);
    for (let i = 1; i <= 8; i++) ev("pointermove", x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8, tile);
    window.__drag = { tile, ev, x1, y1 };`);
  await delay(250);
  await act(`window.__previewSeen = !!document.querySelector(".drag-preview") && !!document.querySelector("[data-drop-over]");
    const d = window.__drag; d.ev("pointerup", d.x1, d.y1, d.tile);`);
}

try {
  app = spawn(binary, [], { stdio: ["ignore", "ignore", "inherit"] });
  await expect("the app opens", `!!document.querySelector(".app-shell")`);

  // Folder and set sections.
  await act(`document.querySelector('[aria-label="Create folder"]').click();`);
  await expect("New folder dialog opens", `!!document.querySelector('[role="dialog"] input')`);
  await setInput(`document.querySelector('[role="dialog"] input')`, "Proof folder");
  await act(`document.querySelector('[role="dialog"] form').requestSubmit();`);
  await expect("the folder appears in the sidebar", `!!${byText(".folder-link", "Proof folder")}`);
  await act(`${byText(".folder-link", "Proof folder")}.scrollIntoView({ block: "center" });`);
  await expect(
    "the folder is visible in the sidebar, not collapsed away",
    `(() => { const b = ${byText(".folder-link", "Proof folder")}.getBoundingClientRect(); return b.height > 10 && !!document.elementFromPoint(b.left + 20, b.top + b.height / 2)?.closest(".folder-link"); })()`,
  );
  await act(`if (!${byText(".hub-tabs button", "Study sets")}) ${byText(".sidebar-nav button", "Practice")}.click();`);
  await act(`${byText(".hub-tabs button", "Study sets")}.click();`);
  await expect("Study sets shows grouped sections with sample sets under Samples", `!!${byText(".library-group-heading span", "Samples")}`);
  const tile = `document.querySelector(".set-tile")`;
  const setId = await run(`return ${tile}.dataset.setId;`);
  await drag(tile, `${byText(".folder-link", "Proof folder")}.closest("[data-drop-target]")`);
  await expect("dragging showed a preview over a highlighted folder", `window.__previewSeen === true`);
  await expect(
    "dropping a set on a sidebar folder moves it there in storage",
    `(async () => { const f = (await ${stored("folder:")}).find((x) => x.title === "Proof folder"); const s = (await ${stored("set:")}).find((x) => x.id === ${JSON.stringify(setId)}); return !!f && s.folderId === f.id; })()`,
  );
  await expect("the folder now has its own section", `!!${byText(".library-group-heading span", "Proof folder")}`);

  const moved = `document.querySelector('[data-set-id=${JSON.stringify(setId)}]')`;
  await act(`${moved}.querySelector("[data-drag-handle]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));`);
  await expect("right-click opens the set menu with Move to folder", `!!document.querySelector('[role="menu"]') && !!${byText('[role="menu"] *', "Move to folder")}`);
  await act(`${byText('[role="menu"] button', "No folder")}.click();`);
  await expect(
    "No folder moves it back out",
    `(async () => !(await ${stored("set:")}).find((x) => x.id === ${JSON.stringify(setId)}).folderId)()`,
  );

  await act(`document.querySelector('[data-set-id=${JSON.stringify(setId)}] [data-drag-handle]').focus();
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }));`);
  await expect("Shift+F10 opens the same menu with focus inside", `!!document.querySelector('[role="menu"]') && document.querySelector('[role="menu"]').contains(document.activeElement)`);
  await act(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));`);
  await expect("Escape closes it", `!document.querySelector('[role="menu"]')`);

  await drag(`document.querySelector('[data-set-id=${JSON.stringify(setId)}]')`, `${byText(".tabs button", "Favorites")}`);
  await expect(
    "dropping on Favorites stars the set",
    `(async () => (await ${stored("set:")}).find((x) => x.id === ${JSON.stringify(setId)}).favorite === true)()`,
  );
  await act(`document.querySelector('[data-set-id=${JSON.stringify(setId)}] [data-drag-handle]').click();`);
  await expect("a plain click still opens the set", `location.hash.includes("page=set&")`);

  await act(`if (!${byText(".hub-tabs button", "Study sets")}) ${byText(".sidebar-nav button", "Practice")}.click();`);
  await act(`${byText(".hub-tabs button", "Study sets")}.click();`);
  await act(`${byText(".segmented button", "Rows")}.click();`);
  await act(`[...document.querySelectorAll(".library-group-heading button")].find((b) => b.textContent.includes("Samples")).click();`);
  await expect("Rows layout and a collapsed Samples section", `!!document.querySelector(".set-rows") && [...document.querySelectorAll(".library-group-heading button")].find((b) => b.textContent.includes("Samples")).getAttribute("aria-expanded") === "false"`);
  // The reload can drop the driver's reply; the next check waits for the app.
  await act(`window.__beforeReload = true; setTimeout(() => location.reload(), 50);`).catch(() => {});
  await expect("the app reloads", `!window.__beforeReload && !!${byText(".sidebar-nav button", "Practice")}`);
  await act(`if (!${byText(".hub-tabs button", "Study sets")}) ${byText(".sidebar-nav button", "Practice")}.click();`);
  await act(`${byText(".hub-tabs button", "Study sets")}.click();`);
  await expect("layout and collapsed section survive a reload", `!!document.querySelector(".set-rows") && [...document.querySelectorAll(".library-group-heading button")].find((b) => b.textContent.includes("Samples")).getAttribute("aria-expanded") === "false"`);

  // Notes.
  await act(`${byText(".sidebar-nav button", "Library")}.click();`);
  await act(`${byText(".hub-tabs button", "Sources & notes")}.click();`);
  await act(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("Notes ·")).click();`);
  const courseTitle = await run(`return (await ${stored("course:")})[0].title;`);
  for (const title of ["Proof note A", "Proof note B"]) {
    await act(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("New note")).click();`);
    await expect(`note editor opens for ${title}`, `!!document.querySelector('[role="dialog"] input')`);
    await setInput(`document.querySelector('[role="dialog"] input')`, title);
    await delay(400);
    await act(`document.querySelector('[role="dialog"] [aria-label="Close dialog"]').click();`);
    await expect(`${title} is saved`, `(async () => (await ${stored("note:")}).some((n) => n.title === ${JSON.stringify(title)}))()`);
  }
  await expect("notes are grouped, new ones under Inbox", `!!${byText(".library-group-heading span", "Inbox · no course")}`);
  const noteA = `[...document.querySelectorAll("[data-note-id]")].find((r) => r.textContent.includes("Proof note A"))`;
  await act(`${noteA}.querySelector("[data-drag-handle]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));`);
  await act(`${byText('[role="menu"] button', courseTitle)}.click();`);
  await expect(
    "Add to course from the menu links the note to that course",
    `(async () => (await ${stored("note:")}).find((n) => n.title === "Proof note A").body.includes("#course="))() && !!${byText(".library-group-heading span", courseTitle)}`,
  );
  const noteB = `[...document.querySelectorAll("[data-note-id]")].find((r) => r.textContent.includes("Proof note B"))`;
  await drag(noteB, `[...document.querySelectorAll(".library-group-heading")].find((h) => h.textContent.includes(${JSON.stringify(courseTitle)}))`);
  await expect(
    "dragging a note onto a course section adds it to that course",
    `(async () => (await ${stored("note:")}).find((n) => n.title === "Proof note B").body.includes("#course="))()`,
  );
  await act(`${noteA}.querySelector("[data-drag-handle]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));`);
  await act(`${byText('[role="menu"] button', "Delete note…")}.click();`);
  await expect("Delete note asks first", `!!document.querySelector('[role="dialog"][aria-label="Delete note"]')`);
  await act(`${byText('[role="dialog"] button', "Delete note")}.click();`);
  await expect("confirming deletes the note", `(async () => !(await ${stored("note:")}).some((n) => n.title === "Proof note A"))()`);

  await writeFile(join(dir, "verification.json"), JSON.stringify({ checks }, null, 2) + "\n");
  console.log("Receipt:", join(dir, "verification.json"));
} finally {
  if (app?.exitCode === null) app.kill();
}
