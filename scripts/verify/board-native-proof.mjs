// Native proof of the study board in the real WKWebView, in a hidden window with a throwaway profile. Needs:
//   VITE_FRONT=board npm run build && npx tauri build --features proof --no-bundle --config src-tauri/tauri.proof.conf.json
// Add "ask" to send one short made-up sentence to each helper installed here, on the plan you are signed in to.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve("work/board-native"), folder = resolve(root, "shared"), store = randomBytes(16).toString("hex"), asking = process.argv.includes("ask");
await rm(root, { recursive: true, force: true });
await mkdir(folder, { recursive: true });
process.env.LUMEN_PROOF_DIR = root;
const { run } = await import("./tauri-driver.mjs");
let app;
// macOS stops the frame clock of a window nobody can see, so a timer stands in for it here. Movement itself is not proven by this.
const clock = "window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16); window.cancelAnimationFrame = clearTimeout; return true";
async function start() {
  await rm(resolve(root, "endpoint"), { force: true });
  app = spawn(resolve("src-tauri/target/release/lumen-desktop"), [], { env: { ...process.env, LUMEN_PROOF_DIR: root, LUMEN_PROOF_STORE: store, LUMEN_PROOF_BACKGROUND: "1", LUMEN_PROOF_SHARED_DIR: folder }, stdio: "ignore" });
  for (let i = 0; i < 100; i++) { try { await stat(resolve(root, "endpoint")); break; } catch { await sleep(100); } }
  for (let i = 0; i < 30; i++) { try { if (await run("return document.querySelectorAll('.react-flow__node').length > 0", 1500)) return void (await run(clock)); } catch { /* still opening */ } await sleep(200); }
  throw new Error("The board did not open.");
}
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
  await start();
  await until(`const n = [...document.querySelectorAll('.react-flow__node')]; return n.length === 4 && document.querySelector('.bd-name').textContent === "才 and 就" && n.every((x) => getComputedStyle(x).visibility === "visible" && x.getBoundingClientRect().height > 40)`, "four drawn cards");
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
  await until(`return [...document.querySelectorAll(".bd-picture button")].some((b) => b.textContent.includes("Make it a reading"))`, "the words of the picture");
  await run(helpersJs + `const f = document.querySelector("[data-card-picture]"), r = f.getBoundingClientRect(), x = r.left + r.width * 284 / 900, y = r.top + r.height * 100 / 240; f.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: y, pointerType: "mouse" })); await wait(100);`);
  assert.match(await until(`return document.querySelector(".bd-hover-card")?.textContent`, "the word card over the picture"), /火车站.*train station/);
  pass("A pasted picture lands on the board, and resting on a word in it shows its meaning");

  // The shared folder, with this script as the other computer.
  assert.equal(await run("return await window.lumenDesktop.board.shared.get()"), null);
  await run(helpersJs + `document.querySelector(".bd-name").click(); await wait(200); button("Choose a folder").click(); await wait(200);`);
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

  // Writing survives closing.
  await run(helpersJs + `if (!button("Application")) { document.querySelector(".bd-name").click(); await wait(200); } button("Application").click(); await wait(500); const t = text("draft"); if (t.contentEditable !== "plaintext-only") throw new Error("The draft can't be written in"); t.focus(); getSelection().selectAllChildren(t); getSelection().collapseToEnd(); document.execCommand("insertText", false, " Written natively."); await wait(900); t.blur(); await wait(700);`);
  await until(`return document.querySelector(".bd-saved")?.textContent === ""`, "saving");
  await stop(); await start();
  assert.deepEqual(await run(helpersJs + `return [document.querySelector(".bd-name").textContent, text("draft").innerText.includes("Written natively."), await window.lumenDesktop.board.shared.get()]`), ["Application: river project", true, folder]);
  await run(helpersJs + `document.querySelector(".bd-name").click(); await wait(200); button("才 and 就").click();`);
  await until(`return document.querySelector(".bd-picture img")?.naturalWidth === 900`, "the picture after a restart");
  pass("After closing and opening again, the board, the draft, the picture and the folder are still there");

  const found = await run(`return (await window.__TAURI_INTERNALS__.invoke("helpers_find")).filter((h) => h.found).map((h) => h.helper)`);
  pass("AI apps found here:", found.join(", ") || "none");
  if (asking) for (const helper of found) {
    await run(`window.proofSaid = null; const from = performance.now(); window.__TAURI_INTERNALS__.invoke("helper_ask", { id: "proof-${helper}", helper: "${helper}", rules: "Answer in one short sentence.", words: "What does 火车站 mean in English?", onEvent: "__CHANNEL__:" + window.__TAURI_INTERNALS__.transformCallback(() => {}) }).then((text) => { window.proofSaid = { text, ms: Math.round(performance.now() - from) }; }, (e) => { window.proofSaid = { error: String(e) }; });`);
    const said = await until("return window.proofSaid", "an answer from " + helper, 700);
    console.log(said.text && /station/i.test(said.text) ? "PASS" : "NOTE", helper, JSON.stringify(said));
  }
} catch (e) { console.log("FAIL", e.message); process.exitCode = 1; }
finally { app?.kill(); }
