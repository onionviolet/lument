// Native proof of the study board in the real WKWebView, in a hidden window with a throwaway profile. Needs:
//   npm run build && npx tauri build --features proof --no-bundle --config src-tauri/tauri.proof.conf.json
// Add "ask" to send one short made-up sentence to each helper installed here, on the plan you are signed in to.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { madePdfs } from "./pdf-made.mjs";

const root = resolve("work/board-native"), folder = resolve(root, "shared"), store = randomBytes(16).toString("hex"), asking = process.argv.includes("ask");
await rm(root, { recursive: true, force: true });
await mkdir(folder, { recursive: true });
process.env.LUMEN_PROOF_DIR = root;
const { run } = await import("./tauri-driver.mjs");
let app;
// macOS stops the frame clock of a window nobody can see, so a timer stands in for it here. Movement itself is not proven by this.
const clock = "window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16); window.cancelAnimationFrame = clearTimeout; return true";
async function start(first = false) {
  await rm(resolve(root, "endpoint"), { force: true });
  app = spawn(resolve("src-tauri/target/release/lumen-desktop"), [], { env: { ...process.env, LUMEN_PROOF_DIR: root, LUMEN_PROOF_STORE: store, LUMEN_PROOF_BACKGROUND: "1", LUMEN_PROOF_SHARED_DIR: folder }, stdio: "ignore" });
  for (let i = 0; i < 100; i++) { try { await stat(resolve(root, "endpoint")); break; } catch { await sleep(100); } }
  // Lumen opens at Today. The first time there is no board yet, and after that the one last used comes first.
  await when("return !!document.querySelector('.today-boards button:not(:disabled)') && !location.hash.includes('board')", "Today");
  if (first) pass("Lumen opens at Today");
  if (first) {
    const strip = await run(`const w = (c) => window.__TAURI_INTERNALS__.invoke("plugin:window|" + c, { label: "main" }), a = await w("inner_size"), b = await w("outer_size"), s = document.querySelector(".strip").getBoundingClientRect(), first = document.querySelector(".fold-button").getBoundingClientRect(); return { same: a.height === b.height, top: s.top, first: first.left, grip: document.elementFromPoint(innerWidth / 2, 18).closest("[data-tauri-drag-region]")?.className }`);
    assert.ok(strip.same && strip.top === 0 && strip.first > 72 && strip.grip === "strip", "The strip is not the title bar: " + JSON.stringify(strip));
    pass("The tabs sit in the title bar, clear of the window's own buttons", `the first control starts at ${Math.round(strip.first)} px`);
    const looks = await run(`const b = document.querySelector(".strip .look-switch"), t = () => document.documentElement.dataset.theme, seen = [t()]; for (let i = 0; i < 2; i++) { b.click(); await new Promise((r) => setTimeout(r, 300)); seen.push(t()); } return seen`);
    assert.deepEqual(looks, ["dark", "light", "dark"]);
    pass("Lumen starts dark, and the switch turns it light and back");
  }
  await press(first ? "[data-warm-page=board], .rail nav button:nth-child(3)" : ".board-tile");
  if (first) { await when("return [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Look at the sample boards'))", "the start page"); await run("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Look at the sample boards')).click(); return true"); }
  await when("return document.querySelectorAll('.react-flow__node').length > 0", "the board"); await run(clock);
}
/** Asks until it is so. A page that is still loading doesn't answer. */
const when = async (script, what) => { for (let i = 0; i < 40; i++) { try { if (await run(script, 1500)) return; } catch { /* still opening */ } await sleep(200); } throw new Error("Never opened: " + what); };
/** Opening a board loads the page again, so the click may never answer. */
const press = (selector) => run(`setTimeout(() => document.querySelector(${JSON.stringify(selector)}).click(), 50); return true`);
const stop = async () => { const gone = new Promise((done) => app.once("exit", done)); app.kill(); await gone; };
const pass = (name, more = "") => console.log("PASS", name, more);
const until = async (script, what, tries = 40) => { for (let i = 0; i < tries; i++) { const v = await run(script); if (v) return v; await sleep(200); } throw new Error("Never happened: " + what); };
const helpersJs = `
  const text = (id) => document.querySelector('[data-card-text="' + id + '"]');
  const spot = (id, words) => { const walk = document.createTreeWalker(text(id), NodeFilter.SHOW_TEXT), nodes = []; let all = ""; for (let n = walk.nextNode(); n; n = walk.nextNode()) { nodes.push([n, all.length]); all += n.data; } const at = all.indexOf(words); if (at < 0) throw new Error("Not there: " + words); const put = (i) => { const [n, from] = nodes.filter(([, from]) => from <= i).at(-1); return [n, i - from]; }, r = document.createRange(); r.setStart(...put(at)); const [last, off] = put(at + words.length - 1); r.setEnd(last, off + 1); return r; };
  const point = async (id, words) => { const r = spot(id, words), s = getSelection(); s.removeAllRanges(); s.addRange(r); text(id).dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 })); await new Promise((d) => setTimeout(d, 250)); };
  const button = (name, within = document) => [...within.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(name) || b.getAttribute("aria-label") === name);
  const wait = (ms) => new Promise((d) => setTimeout(d, ms));
`;
try {
  await start(true);
  await until(`const n = [...document.querySelectorAll('.react-flow__node')]; return n.length === 4 && document.querySelector('.trail [data-last]')?.textContent === "才 and 就" && n.every((x) => getComputedStyle(x).visibility === "visible" && x.getBoundingClientRect().height > 40)`, "four drawn cards");
  pass("The board opens with its cards drawn");
  const marks = await run(helpersJs + `const r = spot("train", "火车站").getBoundingClientRect(); const c = document.caretRangeFromPoint?.(r.left + 4, r.top + r.height / 2) ?? document.caretPositionFromPoint?.(r.left + 4, r.top + r.height / 2); return { highlights: !!CSS.highlights?.size, caret: !!c, node: text("train").contains(c?.startContainer ?? c?.offsetNode ?? null) && /[火车站]/.test((c?.startContainer ?? c?.offsetNode)?.data ?? "") }`);
  assert.deepEqual(marks, { highlights: true, caret: true, node: true });
  pass("Colored marks and finding the word under the pointer work in the Mac's own web view");
  await run(helpersJs + `const r = spot("train", "火车站").getBoundingClientRect(); for (const x of [2, 4, 6]) { text("train").dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: r.left + x, clientY: r.top + r.height / 2, pointerType: "mouse" })); text("train").dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: r.left + x, clientY: r.top + r.height / 2 })); await wait(60); }`);
  const card = await until(`return document.querySelector(".bd-hover-card")?.textContent`, "the word card");
  assert.match(card, /火车站.*train station/);
  pass("Resting on a word shows its reading and meaning");
  await run(helpersJs + `await point("train", "六点就起床了"); if (!document.querySelector(".bd-composer")) throw new Error("No box opened"); await point("train", "睡着"); button("Hide it").click(); await wait(400);`);
  await until(`return document.querySelectorAll('.bd-card[data-kind="question"]').length === 2`, "the question");
  pass("Pointing at words opens the box, and hiding them makes a question");

  // A picture with known words in known places. The first reading can take 20 seconds while macOS prepares its model, and
  // macOS puts the page of a hidden window to sleep after about five, so this starts the reading and then asks for the result.
  await run(`
    const c = document.createElement("canvas"); c.width = 900; c.height = 420; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 900, 420); g.fillStyle = "#111"; g.font = "64px PingFang SC"; g.textBaseline = "top";
    g.fillText("我们在火车站见面", 60, 60); g.fillText("今天天气很好", 60, 240);
    const b = await new Promise((d) => c.toBlob(d, "image/png")), from = performance.now();
    window.proofRead = null; window.lumenDesktop.board.readPicture(b).then((lines) => { window.proofRead = { lines, ms: Math.round(performance.now() - from) }; }, (e) => { window.proofRead = { error: String(e) }; });`);
  const read = await until("return window.proofRead", "the reading of the picture", 300);
  assert.equal(read.error, undefined);
  assert.deepEqual(read.lines.map((l) => l.text.replace(/\s/g, "")), ["我们在火车站见面", "今天天气很好"]);
  const [first] = read.lines, fire = first.marks[3];
  assert.equal(first.marks.length, 8); assert.equal(fire.text, "火");
  const middle = [fire.box[0] + fire.box[2] / 2, fire.box[1] + fire.box[3] / 2].map((n, i) => n * [900, 420][i]);
  pass("Words in a picture are read on this Mac", `${read.ms} ms; 火 found at ${middle.map(Math.round)}, drawn at 284,92`);
  assert.ok(Math.abs(middle[0] - 284) < 32 && Math.abs(middle[1] - 92) < 32, "The place of 火 is off");

  // The same picture pasted onto the board, read with its button, and a word in it looked up.
  await run(`const c = document.createElement("canvas"); c.width = 900; c.height = 240; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 900, 240); g.fillStyle = "#111"; g.font = "64px PingFang SC"; g.textBaseline = "top"; g.fillText("我们在火车站见面", 60, 60);
    const b = await new Promise((d) => c.toBlob(d, "image/png")), d = new DataTransfer(); d.items.add(new File([b], "page.png", { type: "image/png" })); document.activeElement?.blur(); window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d }));`);
  await until(`return document.querySelector(".bd-picture img")?.naturalWidth === 900`, "the pasted picture");
  await run(helpersJs + `button("Read the words in it").click()`);
  await until(`return [...document.querySelectorAll(".bd-picture button")].some((b) => b.textContent.includes("Make it a reading"))`, "the words of the picture", 150);
  await run(helpersJs + `const f = document.querySelector("[data-card-picture]"), r = f.getBoundingClientRect(), x = r.left + r.width * 284 / 900, y = r.top + r.height * 100 / 240; f.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: y, pointerType: "mouse" })); await wait(100);`);
  assert.match(await until(`return document.querySelector(".bd-hover-card")?.textContent`, "the word card over the picture"), /火车站.*train station/);
  pass("A pasted picture lands on the board, and resting on a word in it shows its meaning");

  // The shared folder, with this script as the other computer.
  assert.equal(await run("return await window.lumenDesktop.board.shared.get()"), null);
  await run(helpersJs + `button("Board options").click(); await wait(200); button("Choose a folder").click(); await wait(200);`);
  let files = [];
  for (let i = 0; i < 40 && files.length < 3; i++) { await sleep(150); files = (await readdir(resolve(folder, "Lumen boards"), { recursive: true }).catch(() => [])).filter((f) => f.endsWith(".json")); }
  assert.equal(files.length, 3);
  const mine = files.find((f) => f.startsWith("sample-cai-jiu/")), copy = JSON.parse(await readFile(resolve(folder, "Lumen boards", mine), "utf8")), when = `${Date.now()}-0000-otherpc1`;
  assert.ok(!(await readdir(resolve(folder, "Lumen boards"), { recursive: true })).some((f) => f.endsWith(".lumen-tmp")));
  copy.board.cards.push({ id: "from-pc", kind: "note", place: { x: 0, y: 700, w: 260, h: 0 }, by: "you", text: "Written on the other computer.", at: { place: when, by: when, text: when } });
  copy.seen.otherpc1 = when;
  await writeFile(resolve(folder, "Lumen boards/sample-cai-jiu/otherpc1.json"), JSON.stringify(copy));
  // Lumen checks by itself only while its window can be seen, so the button is pressed here.
  const check = () => run(helpersJs + `button("Check now").click(); return true`);
  await check();
  await until(`return document.querySelector('[data-id="from-pc"]')?.textContent.includes("Written on the other computer.")`, "the other computer's note");
  pass("Boards go into the chosen folder, one file for each device, and another computer's note comes in");
  // A copy this Lumen can't read is left alone.
  await writeFile(resolve(folder, "Lumen boards/sample-cai-jiu/broken01.json"), "{"); await check();
  await until(`return [...document.querySelectorAll('.bd-panel [role="status"]')].some((p) => p.textContent.includes("could not be read"))`, "the message about the broken copy");
  assert.equal(await readFile(resolve(folder, "Lumen boards/sample-cai-jiu/broken01.json"), "utf8"), "{");
  await rm(resolve(folder, "Lumen boards/sample-cai-jiu/broken01.json"));
  pass("A damaged copy is reported and left alone");

  // The pen in the Mac's own view, as a stylus would send it.
  const inked = `const s = [...document.querySelectorAll('[data-id="train"] [data-ink]')].at(-1).getBoundingClientRect(), w = spot("train", "睡着").getBoundingClientRect(); return [Math.round(s.left + s.width / 2 - w.left - w.width / 2), Math.round(s.top - w.bottom)];`;
  await run(helpersJs + `document.activeElement?.blur(); dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await wait(200); if (document.querySelector(".bd-panel")) button("Board options").click(); await wait(200); button("Pen").click(); await wait(200);
    const w = spot("train", "睡着").getBoundingClientRect(), sheet = document.querySelector(".bd-pen-sheet"), send = (type, x) => sheet.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "pen", clientX: x, clientY: w.bottom + 2, button: type === "pointermove" ? -1 : 0 }));
    send("pointerdown", w.left); for (let i = 1; i <= 8; i++) send("pointermove", w.left + (w.width * i) / 8); send("pointerup", w.right); await wait(300); button("Done").click();`);
  await until(`return document.querySelectorAll('[data-id="train"] [data-ink]').length === 1`, "the line");
  const drawnAt = await run(helpersJs + inked); assert.ok(Math.abs(drawnAt[0]) <= 3 && Math.abs(drawnAt[1]) <= 6, "The line is not under its word: " + drawnAt);
  pass("A line drawn with a stylus lands on the reading, under its word", String(drawnAt));

  // Writing survives closing.
  await run(helpersJs + `button("Application", document.querySelector("#workspace-sidebar")).click(); await wait(500); const t = text("draft"); if (t.contentEditable !== "plaintext-only") throw new Error("The draft can't be written in"); t.focus(); getSelection().selectAllChildren(t); getSelection().collapseToEnd(); document.execCommand("insertText", false, " Written natively."); await wait(900); t.blur(); await wait(700);`);
  await until(`return document.querySelector(".save-bar")?.textContent === "Saved on this device"`, "saving");
  await stop(); await start();
  assert.deepEqual(await run(helpersJs + `return [document.querySelector(".trail [data-last]").textContent, text("draft").innerText.includes("Written natively."), await window.lumenDesktop.board.shared.get()]`), ["Application: river project", true, folder]);
  await run(helpersJs + `button("才 and 就", document.querySelector("#workspace-sidebar")).click();`);
  await until(`return document.querySelector(".bd-picture img")?.naturalWidth === 900`, "the picture after a restart");
  const again = await run(helpersJs + inked); assert.ok(Math.abs(again[0]) <= 3 && Math.abs(again[1]) <= 6, "The line left its word: " + again);
  pass("After closing and opening again, the board, the draft, the picture, the drawn line and the folder are still there");

  // The menu's "Close tab" sends this. It closes the open tab, and on Today it does nothing. The window stays either way.
  const strip = `return [...document.querySelectorAll(".open-tabs .tab-name")].map((b) => b.firstElementChild.nextElementSibling.textContent)`, tabs = await run(strip);
  assert.equal(tabs[0], "Today"); assert.ok(tabs.includes("才 and 就") && tabs.includes("Application: river project"), "Tabs after a restart: " + tabs);
  pass("Tabs are still there after closing and opening again", tabs.join(" | "));
  const closeTab = `await window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: "lumen:close-tab", payload: null }); await new Promise((d) => setTimeout(d, 400)); ` + strip;
  const fewer = await run(closeTab); assert.equal(fewer.length, tabs.length - 1); assert.ok(!fewer.includes("才 and 就"));
  await run(helpersJs + `button("Today", document.querySelector(".open-tabs")).click(); await wait(300);`); assert.deepEqual(await run(closeTab), fewer);
  pass("Close tab closes the open tab, and Today stays");

  // PDFs in the Mac's own web view: a printed sheet becomes a guide, and a reading opens as its printed page with words that can be picked.
  await run(clock);
  const pdfs = await madePdfs(), give = (input, name, bytes) => run(`const f = new DataTransfer(); f.items.add(new File([Uint8Array.from(atob("${Buffer.from(bytes).toString("base64")}"), (c) => c.charCodeAt(0))], "${name}", { type: "application/pdf" })); const i = ${input}; i.files = f.files; i.dispatchEvent(new Event("change", { bubbles: true })); return true`);
  await run(`location.hash = "#page=guides"; return true`); await until(`return !!document.querySelector(".guide-import input[type=file]")`, "the study guides page");
  await give(`document.querySelector(".guide-import input[type=file]")`, "review.pdf", pdfs.review);
  const sheet = await until(`const t = document.querySelector(".guide-import > [role=status]")?.textContent ?? ""; return t.startsWith("Found") && t`, "the questions in the sheet"); assert.match(sheet, /^Found 4 questions in 2 parts/);
  await run(`location.hash = "#page=sources"; return true`); await until(helpersJs + `return !!button("Add source")`, "the Library"); await run(helpersJs + `button("Add source").click(); await wait(300);`);
  await give(`document.querySelector(".modal input[type=file]")`, "Ledgers.pdf", pdfs.columns); await until(helpersJs + `const b = button("Preserve document source"); return !!b && !b.disabled`, "the PDF's preview"); await run(helpersJs + `button("Preserve document source").click(); return true`);
  await until(helpersJs + `return !!button("Original page")`, "the reading"); await run(helpersJs + `button("Original page").click(); return true`);
  const drawn = await until(`const c = document.querySelector('.page[data-page-number="1"] canvas'), t = document.querySelector('.page[data-page-number="1"] .textLayer')?.textContent ?? ""; if (!c?.width || !t.includes("The harbor board")) return null; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] && d[i] < 120) ink++; return ink > 500 && ink`, "the printed page", 80);
  pass("PDFs open here too: a printed sheet becomes a guide, and a reading shows its printed page", `${sheet} ${drawn} dark pixels`);

  const found = await run(`return (await window.__TAURI_INTERNALS__.invoke("helpers_find")).filter((h) => h.found).map((h) => h.helper)`);
  pass("AI apps found here:", found.join(", ") || "none");
  if (asking) for (const helper of found) {
    await run(`window.proofSaid = null; const from = performance.now(); window.__TAURI_INTERNALS__.invoke("helper_ask", { id: "proof-${helper}", helper: "${helper}", rules: "Answer in one short sentence.", words: "What does 火车站 mean in English?", onEvent: "__CHANNEL__:" + window.__TAURI_INTERNALS__.transformCallback(() => {}) }).then((text) => { window.proofSaid = { text, ms: Math.round(performance.now() - from) }; }, (e) => { window.proofSaid = { error: String(e) }; });`);
    const said = await until("return window.proofSaid", "an answer from " + helper, 700);
    console.log(said.text && /station/i.test(said.text) ? "PASS" : "NOTE", helper, JSON.stringify(said));
  }
} catch (e) { console.log("FAIL", e.message); process.exitCode = 1; }
finally { app?.kill(); }
