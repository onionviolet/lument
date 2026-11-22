// Native proof of multi-select, your own set order, drag auto-scroll and Recently
// deleted, in the desktop WKWebView with a fresh store. Drags and modifier clicks are
// synthetic events dispatched in the page, not a physical trackpad.
// Build with: npm run build && npx tauri build --features proof --config src-tauri/tauri.proof.conf.json
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const binary = resolve("src-tauri/target/release/bundle/macos/Lumen Proof.app/Contents/MacOS/lumen-desktop");
const dir = await mkdtemp(resolve("work/trash-select-native-"));
process.env.LUMEN_PROOF_DIR = dir;
process.env.LUMEN_PROOF_STORE = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const { run } = await import("./tauri-driver.mjs");
const checks = [];
let app;
async function expect(label, expression, timeout = 15000) {
  const deadline = Date.now() + timeout;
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
const setSelect = (selector, value) =>
  act(`const i = ${selector}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event("change", { bubbles: true }));`);
const record = (key) => `(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); });
  const v = await new Promise((ok) => { const r = db.transaction("objects").objectStore("objects").get(${key}); r.onsuccess = () => ok(r.result); }); db.close(); return v; })()`;
const stored = (prefix) => `(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); });
  const all = await new Promise((ok) => { const t = db.transaction("objects").objectStore("objects"); const k = t.getAllKeys(); const v = t.getAll(); v.onsuccess = () => ok(k.result.map((key, i) => [key, v.result[i]])); });
  db.close(); return all.filter(([k]) => String(k).startsWith(${JSON.stringify(prefix)})).map(([, v]) => v); })()`;
const dialogButton = (title, text) => byText("button", text, `document.querySelector('[role="dialog"][aria-label=${JSON.stringify(title)}]')`);
// A real click: pointerdown, pointerup, then click, with the modifier held.
const modClick = (element, mods) =>
  act(`const el = ${element}; const r = el.getBoundingClientRect(); const at = { bubbles: true, cancelable: true, pointerId: 3, isPrimary: true, button: 0, clientX: r.left + 10, clientY: r.top + r.height / 2, ${mods} };
    el.dispatchEvent(new PointerEvent("pointerdown", { ...at, buttons: 1 })); el.dispatchEvent(new PointerEvent("pointerup", at)); el.dispatchEvent(new MouseEvent("click", at));`);
// Press, move in steps, hold, then release, so React renders the preview in between.
async function drag(from, to, { at = "center", hold = 250, release = true } = {}) {
  await act(`const tile = ${from}; const handle = tile.querySelector("[data-drag-handle]"); const target = ${to};
    if (${JSON.stringify(at)} !== "bottom-edge") target.scrollIntoView({ block: "center" });
    const a = handle.getBoundingClientRect(), b = target.getBoundingClientRect();
    const ev = (type, x, y, el) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 9, isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y }));
    const x0 = a.left + 20, y0 = a.top + a.height / 2;
    const x1 = ${JSON.stringify(at)} === "left" ? b.left + b.width * 0.25 : b.left + b.width / 2;
    const y1 = ${JSON.stringify(at)} === "bottom-edge" ? Math.min(b.bottom, innerHeight) - 8 : b.top + b.height / 2;
    ev("pointerdown", x0, y0, handle);
    for (let i = 1; i <= 8; i++) ev("pointermove", x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8, tile);
    window.__drag = { tile, ev, x1, y1 };`);
  await delay(hold);
  if (release) await act(`const d = window.__drag; d.ev("pointerup", d.x1, d.y1, d.tile);`);
}

try {
  app = spawn(binary, [], { stdio: ["ignore", "ignore", "inherit"] });
  await expect("the app opens", `!!document.querySelector(".app-shell")`);

  // Enough folders that the sidebar folder list scrolls.
  for (let i = 1; i <= 14; i++) {
    await act(`document.querySelector('[aria-label="Create folder"]').click();`);
    await expect(`folder dialog ${i} opens`, `!!document.querySelector('[role="dialog"] input')`);
    await setInput(`document.querySelector('[role="dialog"] input')`, `Folder ${String(i).padStart(2, "0")}`);
    await act(`document.querySelector('[role="dialog"] form').requestSubmit();`);
    await expect(`folder ${i} appears`, `!!${byText(".folder-link", `Folder ${String(i).padStart(2, "0")}`)}`);
  }
  await act(`if (!${byText(".hub-tabs button", "Study sets")}) ${byText(".sidebar-nav button", "Practice")}.click();`);
  await act(`${byText(".hub-tabs button", "Study sets")}.click();`);
  await expect("Study sets lists the sample sets", `document.querySelectorAll(".set-tile").length >= 2`);

  // Auto-scroll: hold a dragged set at the bottom edge of the folder list.
  const list = `document.querySelector(".folder-list")`;
  await act(`${list}.scrollTop = 0; document.querySelector(".sidebar").scrollTop = 0;`);
  const listTop = await run(`return ${list}.getBoundingClientRect().top;`);
  const lastFolder = byText(".folder-link", "Folder 14");
  await expect("the last folder starts out of view", `${lastFolder}.getBoundingClientRect().top > innerHeight`);
  // Hold the dragged set at the window's bottom edge over the sidebar.
  await drag(`document.querySelector(".set-tile")`, `document.querySelector(".sidebar")`, { at: "bottom-edge", hold: 3000, release: false });
  await expect(
    "holding a drag at the bottom edge scrolls the sidebar toward lower folders",
    `${list}.getBoundingClientRect().top < ${listTop} - 20 || ${list}.scrollTop > 20`,
  );
  await act(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));`);
  await expect("Escape ends the drag", `!document.querySelector(".drag-preview")`);

  // Multi-select and move together.
  const ids = await run(`return [...document.querySelectorAll(".set-tile")].slice(0, 2).map((t) => t.dataset.setId);`);
  const title = (id) => `document.querySelector('[data-set-id=${JSON.stringify(id)}] .set-title-button')`;
  const before = await run(`return location.hash;`);
  await modClick(title(ids[0]), "metaKey: true");
  await modClick(title(ids[1]), "metaKey: true");
  await expect(
    "Cmd click selects two sets without opening them",
    `location.hash === ${JSON.stringify(before)} && document.querySelectorAll(".set-tile[data-selected]").length === 2 && /2 sets selected/.test(document.querySelector(".selection-bar")?.textContent || "")`,
  );
  await drag(`document.querySelector('[data-set-id=${JSON.stringify(ids[0])}]')`, `${byText(".folder-link", "Folder 01")}.closest("[data-drop-target]")`);
  await expect(
    "dragging one selected set moves both to the folder",
    `(async () => { const f = (await ${stored("folder:")}).find((x) => x.title === "Folder 01"); const sets = await ${stored("set:")}; return ${JSON.stringify(ids)}.every((id) => sets.find((s) => s.id === id).folderId === f.id); })()`,
  );
  await expect("the selection clears after a group move", `!document.querySelector(".selection-bar")`);
  await modClick(title(ids[0]), "metaKey: true");
  await expect("Cmd click selects again", `!!document.querySelector(".selection-bar")`);
  await act(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));`);
  await expect("Escape clears the selection", `!document.querySelector(".selection-bar")`);
  await modClick(title(ids[0]), "");
  await expect("a plain click still opens the set", `location.hash.includes("page=set&")`);

  // Your own order.
  await act(`if (!${byText(".hub-tabs button", "Study sets")}) ${byText(".sidebar-nav button", "Practice")}.click();`);
  await act(`${byText(".hub-tabs button", "Study sets")}.click();`);
  await setSelect(`document.querySelector('[aria-label="Sort sets"]')`, "manual");
  await expect("Sort: Your order makes set tiles drop targets", `document.querySelectorAll('.set-tile[data-drop-sides="x"]').length >= 2`);
  const group = `[...document.querySelectorAll(".library-group")].find((g) => g.textContent.includes("Folder 01"))`;
  const orderIn = `[...${group}.querySelectorAll(".set-tile")].map((t) => t.dataset.setId)`;
  const start = await run(`return ${orderIn};`);
  assert.equal(start.length, 2, "two sets in Folder 01");
  await drag(`document.querySelector('[data-set-id=${JSON.stringify(start[1])}]')`, `document.querySelector('${"[data-set-id=" + JSON.stringify(start[0]) + "]"}')`, { at: "left" });
  await expect(
    "dropping a set on another's left half places it first, in storage and on screen",
    `(async () => { const sets = await ${stored("set:")}; const a = sets.find((s) => s.id === ${JSON.stringify(start[1])}), b = sets.find((s) => s.id === ${JSON.stringify(start[0])});
      return a.order < b.order && JSON.stringify(${orderIn}) === ${JSON.stringify(JSON.stringify([start[1], start[0]]))}; })()`,
  );
  // The reload can drop the driver's reply; the next check waits for the app.
  await act(`window.__beforeReload = true; setTimeout(() => location.reload(), 50);`).catch(() => {});
  await expect("the app reloads", `!window.__beforeReload && !!${byText(".sidebar-nav button", "Practice")}`, 30000);
  await act(`if (!${byText(".hub-tabs button", "Study sets")}) ${byText(".sidebar-nav button", "Practice")}.click();`);
  await act(`${byText(".hub-tabs button", "Study sets")}.click();`);
  await expect(
    "your order and the sort choice survive a reload",
    `document.querySelector('[aria-label="Sort sets"]').value === "manual" && JSON.stringify(${orderIn}) === ${JSON.stringify(JSON.stringify([start[1], start[0]]))}`,
  );

  // Recently deleted keeps a deleted set's media.
  const setId = start[0];
  await act(`location.hash = "#page=editor&set=${setId}";`);
  await expect("the editor opens with an image input", `!!document.querySelector('.edit-card input[type=file]')`);
  await act(`const c = document.createElement("canvas"); c.width = 24; c.height = 24; const g = c.getContext("2d"); g.fillStyle = "#3a6"; g.fillRect(0, 0, 24, 24);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
    const dt = new DataTransfer(); dt.items.add(new File([blob], "proof.png", { type: "image/png" }));
    const input = document.querySelector('.edit-card input[type=file]'); input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true }));`);
  await expect(
    "the card image is stored as a media file",
    `(async () => { const s = await ${record(`"set:${setId}"`)}; return s.cards.some((c) => String(c.termImage || c.definitionImage || "").startsWith("lumen-blob:")); })()`,
  );
  const ref = await run(`const s = await ${record(`"set:${setId}"`)}; const c = s.cards.find((c) => String(c.termImage || c.definitionImage || "").startsWith("lumen-blob:")); return c.termImage || c.definitionImage;`);
  await act(`location.hash = "#page=set&set=${setId}";`);
  await expect("the set page opens", `!!${byText("button", "Delete set")}`);
  await act(`${byText("button", "Delete set")}.click();`);
  await expect("Delete set asks first and mentions Recently deleted", `/Recently deleted/.test(document.querySelector('[role="dialog"][aria-label="Delete set"]')?.textContent || "")`);
  await act(`${dialogButton("Delete set", "Delete set")}.click();`);
  await expect(
    "the set leaves the library and waits in Recently deleted with its image",
    `(async () => { const live = await ${record(`"set:${setId}"`)}; const t = await ${record(`"trash:${setId}"`)};
      return !live && t?.kind === "set" && t.item.cards.some((c) => (c.termImage || c.definitionImage) === ${JSON.stringify(ref)}); })()`,
  );
  await expect("the sidebar counts it", `/Recently deleted\\s*1/.test(${byText(".sidebar-bottom button", "Recently deleted1")}?.textContent || [...document.querySelectorAll(".sidebar-bottom button")].map((b) => b.textContent).join(" "))`);
  await act(`location.hash = "#page=settings";`);
  await act(`${byText("button", "Find unused media")}.click();`);
  await expect("Find unused media does not offer the deleted set's image", `!!${byText("p", "No unused media.")}`);

  await act(`location.hash = "#page=trash";`);
  await expect("Recently deleted lists the set", `!!document.querySelector('[data-trash-id=${JSON.stringify(setId)}]')`);
  await act(`${byText("button", "Restore", `document.querySelector('[data-trash-id=${JSON.stringify(setId)}]')`)}.click();`);
  await expect(
    "Restore puts the set back with its image and in its folder",
    `(async () => { const s = await ${record(`"set:${setId}"`)}; const t = await ${record(`"trash:${setId}"`)}; const f = (await ${stored("folder:")}).find((x) => x.title === "Folder 01");
      return !t && s.folderId === f.id && s.cards.some((c) => (c.termImage || c.definitionImage) === ${JSON.stringify(ref)}); })()`,
  );

  // Delete now removes it for good; then the image is unused.
  await act(`location.hash = "#page=set&set=${setId}";`);
  await expect("the restored set opens", `!!${byText("button", "Delete set")}`);
  await act(`${byText("button", "Delete set")}.click();`);
  await act(`${dialogButton("Delete set", "Delete set")}.click();`);
  await expect("deleted again", `(async () => !!(await ${record(`"trash:${setId}"`)}))()`);
  await act(`location.hash = "#page=trash";`);
  await act(`${byText("button", "Delete now", `document.querySelector('[data-trash-id=${JSON.stringify(setId)}]')`)}.click();`);
  await expect("Delete now asks first", `!!document.querySelector('[role="dialog"][aria-label="Delete now"]')`);
  await act(`${dialogButton("Delete now", "Cancel")}.click();`);
  await delay(600);
  await expect("Cancel keeps it", `(async () => !!(await ${record(`"trash:${setId}"`)}))()`);
  await act(`${byText("button", "Delete now", `document.querySelector('[data-trash-id=${JSON.stringify(setId)}]')`)}.click();`);
  await act(`${dialogButton("Delete now", "Delete now")}.click();`);
  await expect("confirming removes it for good", `(async () => !(await ${record(`"trash:${setId}"`)}) && !(await ${record(`"set:${setId}"`)}))()`);
  await act(`location.hash = "#page=settings";`);
  await act(`${byText("button", "Find unused media")}.click();`);
  await expect("while Undo could bring it back, its image is still protected", `!!${byText("p", "No unused media.")}`);
  await act(`window.__beforeReload = true; setTimeout(() => location.reload(), 50);`).catch(() => {});
  await expect("the app reloads without Undo", `!window.__beforeReload && !!document.querySelector(".app-shell") && !!${byText("button", "Find unused media")}`, 30000);
  await act(`${byText("button", "Find unused media")}.click();`);
  await expect("after a reload its image counts as unused", `/1 unused files/.test(document.body.textContent)`);

  // Notes: select two and delete them together, then restore all.
  await act(`${byText(".sidebar-nav button", "Library")}.click();`);
  await act(`${byText(".hub-tabs button", "Sources & notes")}.click();`);
  await act(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("Notes ·")).click();`);
  for (const name of ["Proof note A", "Proof note B"]) {
    await act(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("New note")).click();`);
    await expect(`note editor opens for ${name}`, `!!document.querySelector('[role="dialog"] input')`);
    await setInput(`document.querySelector('[role="dialog"] input')`, name);
    await delay(400);
    await act(`document.querySelector('[role="dialog"] [aria-label="Close dialog"]').click();`);
    await expect(`${name} is saved`, `(async () => (await ${stored("note:")}).some((n) => n.title === ${JSON.stringify(name)}))()`);
  }
  const noteTitle = (name) => `[...document.querySelectorAll("[data-note-id]")].find((r) => r.textContent.includes(${JSON.stringify(name)})).querySelector(".note-title-button")`;
  await modClick(noteTitle("Proof note A"), "metaKey: true");
  await modClick(noteTitle("Proof note B"), "shiftKey: true");
  await expect("Cmd then Shift click selects both notes", `/2 notes selected/.test(document.querySelector(".selection-bar")?.textContent || "") && !document.querySelector('[role="dialog"]')`);
  await act(`${byText(".selection-bar button", "Delete…")}.click();`);
  await expect("one dialog asks for both", `!!document.querySelector('[role="dialog"][aria-label="Delete notes"]')`);
  await act(`${dialogButton("Delete notes", "Delete 2 notes")}.click();`);
  await expect(
    "both notes wait in Recently deleted",
    `(async () => { const notes = await ${stored("note:")}; const trash = await ${stored("trash:")}; return !notes.some((n) => n.title.startsWith("Proof note")) && trash.filter((t) => t.kind === "note").length === 2; })()`,
  );
  await act(`location.hash = "#page=trash";`);
  await act(`${byText("button", "Restore all")}.click();`);
  await expect(
    "Restore all brings both back",
    `(async () => { const notes = await ${stored("note:")}; return notes.filter((n) => n.title.startsWith("Proof note")).length === 2 && (await ${stored("trash:")}).length === 0; })()`,
  );

  await writeFile(join(dir, "verification.json"), JSON.stringify({ checks }, null, 2) + "\n");
  console.log("Receipt:", join(dir, "verification.json"), `(${checks.length} checks)`);
} finally {
  if (app?.exitCode === null) app.kill();
}
