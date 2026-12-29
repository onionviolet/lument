// Browser proof of the study board, on made-up boards in isolated in-memory Chrome contexts.
// Serves the source on its own port with a stand-in for the AI helpers, so nothing is sent anywhere.
// Run: node scripts/verify/board-proof.mjs [part ...]   Parts run side by side.
import { chromium, webkit } from "playwright";
import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { madePdfs } from "./pdf-made.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const port = Number(process.env.LUMEN_PROOF_PORT || 5193), origin = `http://127.0.0.1:${port}`, OUT = process.env.LUMEN_PROOF_OUT || "work/proof-output/board";
if (port === 5173) throw new Error("Refusing to use the real-data origin port 5173.");
await mkdir(OUT, { recursive: true });
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
for (let i = 0; i < 60; i++) { try { if ((await fetch(origin)).ok) break; } catch { /* not up yet */ } await sleep(200); }
// LUMEN_PROOF_BROWSER=webkit runs the same parts, with a real mouse and keys, in the engine the Mac app uses.
const safari = process.env.LUMEN_PROOF_BROWSER === "webkit", browser = safari ? await webkit.launch({ headless: true }) : await chromium.launch({ headless: true, channel: "chrome" });

/** Stand-ins that answer at once. `lumenAsked` keeps exactly what each was sent. */
const helpers = () => {
  globalThis.lumenAsked = [];
  const quote = "小文怕迟到，六点就起床了，七点就到了车站。";
  const answers = {
    test: () => "Sure.\n" + JSON.stringify({ questions: [
      { quote, ask: "Was six o'clock early or late for Xiaowen?", options: ["Early", "Late"], answer: "Early", why: "就 says it happened sooner than you'd expect." },
      { quote: "大明才到", ask: "Which word says Daming was late?", answer: "才", why: "才 marks it as late." },
      { quote: "这句话不在课文里。", ask: "Made up?", options: ["Yes", "No"], answer: "Yes", why: "" }] }),
    comment: () => JSON.stringify({ comments: [{ quote: "I thought we had made a mistake.", comment: "What kind of mistake did you suspect?" }] }),
  };
  globalThis.lumenTestHelpers = {
    find: async () => [{ helper: "claude", found: true }, { helper: "chatgpt", found: true }, { helper: "gemini", found: false }],
    ask: async (r, onText) => {
      globalThis.lumenAsked.push(r);
      if (globalThis.lumenFail) throw new Error("You are not signed in. Open Terminal, run claude and sign in there.");
      const kind = r.rules.includes('"questions"') ? "test" : r.rules.includes('"comments"') ? "comment" : "";
      onText("Think about"); await new Promise((done) => setTimeout(done, 150));
      return kind ? answers[kind]() : `**${r.helper}** says: 才 looks back at a later time than expected.`;
    },
    stop: async () => {},
  };
};
async function open(width = 1440, height = 900, shared, samples = true) {
  // WebKit stores no files in a private window, so there each page gets a throwaway profile of its own.
  const dir = safari && await mkdtemp(path(tmpdir(), "lumen-board-proof-"));
  const context = dir ? await webkit.launchPersistentContext(dir, { headless: true, viewport: { width, height } }) : await browser.newContext({ viewport: { width, height } }), page = await context.newPage(), problems = [];
  if (shared) await join(page, shared);
  page.setDefaultTimeout(6000);
  // WebKit reports it when a card is measured twice in one frame. It means "measured again next frame", not a fault.
  page.on("pageerror", (e) => { if (!/^ResizeObserver loop/.test(e.message)) problems.push(e.message); });
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await page.addInitScript(helpers);
  if (!samples) await page.goto(origin);
  else {
    await page.goto(origin + "/#board&id=new"); await page.getByRole("button", { name: "Look at the sample boards" }).click();
    await expect(page.locator(".react-flow__node")).toHaveCount(4);
  }
  // The canvas gets the whole width. Folding the panel leaves the cards where they were on the screen.
  if (samples && width > 800) {
    const at = () => page.locator(".react-flow__node").first().boundingBox(); await page.waitForTimeout(300); const was = await at();
    await page.getByRole("button", { name: "Hide the side panel" }).click(); await page.waitForTimeout(150); expect(Math.round((await at()).x - was.x)).toBe(0);
  }
  await page.waitForTimeout(400);
  return { page, problems, done: async () => { expect(problems).toEqual([]); await context.close(); if (dir) await rm(dir, { recursive: true, force: true }); } };
}
/** Gives a page a shared folder that lives here, the way two computers see one folder through a service that copies it. */
async function join(page, files) {
  await page.exposeFunction("lumenFolder", (what, name, text) => {
    if (what === "list") return [...files].flatMap(([n, f]) => { const m = /^(.+)\/(.+)\.json$/.exec(n); return m ? [{ board: m[1], device: m[2], size: f.text.length, modified: f.at }] : []; });
    if (what === "write") return void files.set(name, { text, at: Date.now() + files.size });
    if (!files.has(name)) throw new Error("No such file");
    return files.get(name).text;
  });
  await page.addInitScript(() => {
    const call = globalThis.lumenFolder, pack = (b) => btoa(Array.from(new Uint8Array(b), (n) => String.fromCharCode(n)).join("")), unpack = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0)).buffer;
    let on = localStorage.getItem("proof.folder");
    globalThis.lumenTestFolder = {
      get: async () => on, choose: async () => { on = "/Users/someone/Study"; localStorage.setItem("proof.folder", on); return on; }, clear: async () => { on = null; localStorage.removeItem("proof.folder"); },
      list: () => call("list"), read: async (b, d) => unpack(await call("read", `${b}/${d}.json`)), write: async (b, d, x) => call("write", `${b}/${d}.json`, pack(x)),
      picture: async (n) => unpack(await call("read", "files/" + n)), putPicture: async (n, x) => call("write", "files/" + n, pack(x)),
    };
  });
}
const node = (page, id) => page.locator(`.react-flow__node[data-id="${id}"]`);
/** The box of some words in a card, as drawn. */
const boxOf = (page, id, words, nth = 0) => page.evaluate(([id, words, nth]) => {
  const walk = document.createTreeWalker(document.querySelector(`[data-card-pages="${id}"]`) ?? document.querySelector(`[data-card-text="${id}"]`), NodeFilter.SHOW_TEXT), nodes = [];
  let text = "";
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { nodes.push([n, text.length]); text += n.data; }
  let at = text.indexOf(words);
  while (nth--) at = text.indexOf(words, at + 1);
  if (at < 0) throw new Error("Not on the card: " + words);
  const put = (i) => { const [n, from] = nodes.filter(([, from]) => from <= i).at(-1); return [n, i - from]; }, r = document.createRange();
  r.setStart(...put(at)); const [last, off] = put(at + words.length - 1); r.setEnd(last, off + 1);
  const b = r.getClientRects(), a = b[0], z = b[b.length - 1];
  return { x1: a.left, y1: a.top + a.height / 2, x2: z.right, y2: z.top + z.height / 2 };
}, [id, words, nth]);
async function pointAt(page, id, words, nth = 0, key) {
  // Switching back to a printed page can move the text under the pointer.
  // Start the drag only when the same words occupy the same screen coordinates.
  let b = await boxOf(page, id, words, nth);
  if (await page.locator(`[data-card-pages="${id}"]`).count()) {
    await page.evaluate(async () => { await document.fonts.ready; });
    await expect.poll(async () => {
      const previous = b;
      await page.evaluate(() => new Promise(requestAnimationFrame));
      b = await boxOf(page, id, words, nth);
      return Object.keys(b).every((key) => b[key] === previous[key]);
    }).toBe(true);
  }
  if (key) await page.keyboard.down(key);
  await page.mouse.move(b.x1 + 1, b.y1); await page.mouse.down(); await page.mouse.move((b.x1 + b.x2) / 2, b.y2, { steps: 3 }); await page.mouse.move(b.x2 - 1, b.y2, { steps: 3 }); await page.mouse.up();
  if (key) await page.keyboard.up(key);
  await expect(page.locator(".bd-composer")).toBeVisible();
  // It opens by the words, under or over them, never across them.
  const box = await page.locator(".bd-composer").boundingBox(), gap = box.y > b.y2 ? box.y - b.y2 : b.y1 - box.y - box.height; expect(gap).toBeGreaterThan(4); expect(gap).toBeLessThan(40);
}
/** Puts a made-up picture on the board through the Picture button. */
async function addPicture(page) {
  const data = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 400; c.height = 200; c.getContext("2d").fillRect(0, 0, 200, 200); return c.toDataURL("image/png").split(",")[1]; });
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Picture", exact: true }).click()]);
  await chooser.setFiles({ name: "page.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") });
}
const saved = async (page) => { await page.waitForTimeout(500); await expect(page.locator(".save-bar")).toHaveText("Saved on this device"); };
/** The name of the open board, as the path at the top gives it. */
const named = (page) => page.locator(".trail [data-last]");
const options = (page) => page.getByRole("button", { name: "Board options" }).click();
const rail = (page, name) => page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name, exact: true }).click();
const turnOnAI = async (page) => { await page.locator(".bd-ai").click(); await page.getByRole("button", { name: "Turn on AI" }).click(); await page.keyboard.press("Escape"); await expect(page.locator(".bd-ai")).toHaveText("AI: full"); };

let made;
/** Starts empty boards and puts made-up PDFs on them. */
async function withPdfs(page) {
  const files = await (made ??= madePdfs());
  return {
    start: async (name) => { await page.goto(origin + "/#board&id=new"); await page.getByPlaceholder("What are you studying?").fill(name); await page.keyboard.press("Enter"); await expect(page.locator(".bd-empty")).toBeVisible(); },
    add: async (name) => { const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Picture", exact: true }).click()]); await c.setFiles({ name: name + ".pdf", mimeType: "application/pdf", buffer: files[name] }); },
  };
}

const parts = {
  async withoutAI() {
    const { page, done } = await open();
    // Point, hide, answer, go over, take back: the whole loop with AI off.
    await pointAt(page, "train", "就", 0);
    await expect(page.locator(".bd-composer")).not.toContainText("Explain");
    await page.screenshot({ path: `${OUT}/1-point.png` });
    await page.getByRole("button", { name: "Hide it" }).click();
    await expect(page.locator(".react-flow__node")).toHaveCount(5);
    const card = page.locator('.bd-card[data-kind="question"]').last();
    await expect(card).toContainText("小文怕迟到，六点");
    await card.locator("input").fill("才"); await page.keyboard.press("Enter");
    await expect(card).toContainText("Not yet");
    await expect(card).not.toContainText("It says");
    await card.getByRole("button", { name: "Try again" }).click();
    await card.locator("input").fill("就"); await page.keyboard.press("Enter");
    await expect(card).toContainText("Right");
    await page.mouse.click(720, 780);
    await page.keyboard.press("Meta+z");
    await expect(page.locator(".react-flow__node")).toHaveCount(4);
    await page.keyboard.press("Meta+Shift+z");
    await expect(page.locator(".react-flow__node")).toHaveCount(5);
    // Typing right after pointing writes a note about those words.
    await pointAt(page, "train", "七点四十才醒");
    await page.keyboard.type("woke up later than planned");
    await expect(page.locator(".bd-composer textarea")).toHaveValue("woke up later than planned");
    await page.keyboard.press("Enter");
    await expect(page.locator('.bd-card[data-kind="note"]').last()).toContainText("woke up later than planned");
    // One round over what is due. The answer's sentence is covered until it is answered.
    await page.keyboard.press("g");
    await expect(page.locator(".bd-round")).toContainText("1 of 1");
    expect(await page.evaluate(() => CSS.highlights.has("bd-hide"))).toBe(true);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${OUT}/2-round.png` });
    await page.keyboard.type("才"); await page.keyboard.press("Enter");
    expect(await page.evaluate(() => CSS.highlights.has("bd-hide"))).toBe(false);
    await page.keyboard.press("Enter");
    await expect(page.locator(".bd-round")).toContainText("1 right, 0 missed");
    await page.getByRole("button", { name: "Done" }).click();
    await saved(page); await page.reload();
    await expect(page.locator(".react-flow__node")).toHaveCount(6);
    await expect(page.locator('.react-flow__node[data-id="q1"]')).toContainText("Right last time");
    await done();
  },
  async words() {
    const { page, done } = await open();
    const b = await boxOf(page, "train", "火车站");
    await page.mouse.move(b.x1 + 4, b.y1); await page.mouse.move(b.x1 + 6, b.y1);
    const hover = page.locator(".bd-hover-card");
    await expect(hover).toContainText("火车站"); await expect(hover).toContainText("station");
    await page.screenshot({ path: `${OUT}/3-word.png` });
    await page.keyboard.press("s");
    await expect(hover).toContainText("Starred");
    await page.keyboard.press("b");
    await expect(page.locator('.bd-card[data-kind="word"]')).toHaveCount(2);
    await expect(hover).toHaveCount(0);
    // A starred word asks first.
    await page.mouse.move(720, 700); await page.mouse.move(b.x1 + 4, b.y1); await page.mouse.move(b.x1 + 6, b.y1);
    await expect(hover).toContainText("You starred this one"); await expect(hover).not.toContainText("station");
    await page.keyboard.press("Space"); await expect(hover).toContainText("station"); await expect(hover).toContainText("On the board");
    // A click holds the card, so the pointer can go into it.
    const c = await boxOf(page, "train", "迟到"); await page.mouse.click(c.x1 + 5, c.y1); await expect(hover).toHaveAttribute("data-pinned", "true");
    await page.mouse.move(700, 760); await page.waitForTimeout(400); await expect(hover).toBeVisible();
    await page.keyboard.press("Escape"); await expect(hover).toHaveCount(0);
    await page.mouse.move(c.x1 + 5, c.y1); await page.mouse.move(c.x1 + 7, c.y1); await page.waitForTimeout(1100);
    await page.getByRole("button", { name: /Words/ }).click();
    await expect(page.locator(".bd-panel")).toContainText("迟到");
    await page.getByRole("button", { name: "Make 1 card" }).click();
    await expect(page.locator('.bd-card[data-kind="word"]')).toHaveCount(3);
    await saved(page);
    await page.goto(origin + "/#page=sets"); await page.reload();
    await expect(page.getByText("Words from 才 and 就").first()).toBeVisible();
    await done();
  },
  async helpers() {
    const { page, done } = await open();
    await turnOnAI(page);
    await pointAt(page, "train", "大明才到");
    await expect(page.getByRole("button", { name: "Claude" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "ChatGPT" }).click();
    await page.keyboard.press("w"); await expect(page.locator(".bd-composer textarea")).toHaveValue("w");
    await page.locator(".bd-composer textarea").fill("why 才 here?");
    await page.getByRole("button", { name: "What gets sent" }).click();
    const shown = await page.locator(".bd-sent pre").first().textContent();
    await page.screenshot({ path: `${OUT}/4-ask.png` });
    await page.locator(".bd-composer textarea").press("Enter");
    const answers = page.locator('.bd-card[data-kind="answer"][data-proposed]');
    await expect(answers).toHaveCount(2); await expect(answers.first()).toContainText("才 looks back"); await expect(answers.last()).toContainText("才 looks back");
    const asked = await page.evaluate(() => globalThis.lumenAsked);
    expect(asked.map((a) => a.helper)).toEqual(["claude", "chatgpt"]); expect(asked[0].words).toBe(shown); expect(shown).toContain("why 才 here?");
    await answers.first().getByRole("button", { name: "Keep" }).click(); await expect(answers).toHaveCount(1);
    await answers.first().getByRole("button", { name: "Throw away" }).click(); await expect(answers).toHaveCount(0);
    // Questions must quote the text, and must be tried before they can be kept.
    await pointAt(page, "train", "六点就起床了");
    await page.getByRole("button", { name: "Test me on it" }).click();
    const asks = page.locator('.bd-card[data-kind="question"][data-proposed]');
    await expect(asks).toHaveCount(4); await expect(page.locator(".bd-said")).toContainText("left out");
    await expect(asks.first().getByRole("button", { name: "Keep" })).toHaveCount(0);
    await asks.first().getByRole("button", { name: "Late" }).click();
    await expect(asks.first()).toContainText("It says: Early");
    await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/5-proposed.png` });
    // The bar and the message above it take the last 112 pixels, and a message must not take a press meant for a card.
    const keep = await asks.first().getByRole("button", { name: "Keep" }).boundingBox(); expect(keep.y + keep.height).toBeLessThanOrEqual(900 - 112);
    if (await page.locator(".bd-said").count()) expect(await page.locator(".bd-said").evaluate((e) => getComputedStyle(e).pointerEvents)).toBe("none");
    await asks.first().getByRole("button", { name: "Keep" }).click();
    await expect(asks).toHaveCount(3);
    await expect(page.locator(".bd-bar .bd-go b")).toHaveText("2");
    // A failure stays on the board with the reason.
    await page.evaluate(() => { globalThis.lumenFail = true; });
    await pointAt(page, "train", "窗外"); await page.getByRole("button", { name: "Explain it" }).click();
    await expect(page.locator(".bd-card").filter({ hasText: "not signed in" }).first()).toContainText("Ask again");
    await page.evaluate(() => { globalThis.lumenFail = false; });
    await page.getByRole("button", { name: "Ask again" }).first().click();
    await expect(page.locator(".bd-card").filter({ hasText: "Explain it" }).first()).toContainText("才 looks back");
    await done();
  },
  async drafts() {
    const { page, done } = await open();
    await turnOnAI(page);
    await options(page); await page.getByRole("button", { name: /Application/ }).click();
    await expect(page.locator(".bd-ai")).toHaveText("AI: feedback only");
    await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/6-draft.png` });
    await page.getByRole("button", { name: "Comment on it" }).click();
    await expect(page.locator('.bd-card[data-kind="answer"]')).toContainText("What kind of mistake");
    const sent = await page.evaluate(() => globalThis.lumenAsked[0]);
    expect(sent.rules).toContain("feedback only"); expect(sent.words).not.toContain("bike pump");
    // On this board the box offers no way to have an answer written.
    await pointAt(page, "draft", "count insects"); await page.locator(".bd-composer textarea").fill("is this a good start");
    await expect(page.locator(".bd-composer").getByRole("button", { name: "Ask", exact: false }).filter({ hasText: /^Ask/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Check my thinking" })).toBeVisible();
    await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    const text = page.locator('[data-card-text="draft"]');
    await text.click(); await page.keyboard.press("Meta+ArrowDown"); await page.keyboard.type(" It changed the count.");
    await expect(page.locator(".bd-count")).toContainText("86 of");
    await page.getByRole("button", { name: "New version" }).click();
    await expect(page.locator('.bd-card[data-kind="draft"]')).toHaveCount(2); await expect(page.locator('.bd-card[data-kind="draft"]').last()).toContainText("It changed the count.");
    await saved(page); await page.reload(); await expect(page.locator('.bd-card[data-kind="draft"]')).toHaveCount(2);
    await done();
  },
  async folder() {
    const files = new Map(), [mac, pc] = await Promise.all([open(1440, 900, files), open(1440, 900, files)]);
    const share = async (p) => { await options(p); await p.getByRole("button", { name: "Choose a folder" }).click(); await expect(p.locator(".bd-shared")).toHaveText("Study"); };
    const check = async (p) => { await p.getByRole("button", { name: "Check now" }).click(); await p.waitForTimeout(150); };
    const draft = (p) => p.locator('[data-card-text="draft"]'), toDraft = async (p) => { await options(p); await p.getByRole("button", { name: /Application/ }).click(); await expect(draft(p)).toBeVisible(); };
    const add = async (p, text) => { await draft(p).click(); await p.keyboard.press("Meta+ArrowDown"); await p.keyboard.type(text); await p.waitForTimeout(700); };
    // A new question and a picture on one computer turn up on the other.
    await pointAt(mac.page, "train", "睡着"); await mac.page.getByRole("button", { name: "Hide it" }).click();
    await expect(mac.page.locator('.bd-card[data-kind="question"]')).toHaveCount(2); await mac.page.keyboard.press("Escape");
    await addPicture(mac.page);
    await expect(mac.page.locator(".bd-picture img")).toBeVisible(); await saved(mac.page);
    await share(mac.page); await expect.poll(() => files.size).toBeGreaterThanOrEqual(4);
    await share(pc.page); await expect(pc.page.getByText("In step with 1 other computer.")).toBeVisible();
    await pc.page.screenshot({ path: `${OUT}/9-folder.png` }); await pc.page.keyboard.press("Escape");
    await expect(pc.page.locator('.bd-card[data-kind="question"]')).toHaveCount(2); await expect(pc.page.locator(".bd-picture img")).toBeVisible();
    // Clicking into a draft without typing must not put an old text over a newer one.
    await mac.page.keyboard.press("Escape"); await toDraft(mac.page); await toDraft(pc.page);
    await draft(pc.page).click();
    await add(mac.page, " From the Mac."); await mac.page.keyboard.press("Escape");
    await mac.page.waitForTimeout(1500); await pc.page.evaluate(() => window.dispatchEvent(new Event("focus"))); await pc.page.waitForTimeout(500);
    await pc.page.keyboard.press("Escape"); await expect(draft(pc.page)).toContainText("From the Mac.");
    await pc.page.waitForTimeout(700); await expect(draft(pc.page)).toContainText("From the Mac.");
    // Both write in the same draft before either has seen the other: both texts are still there, on both.
    await Promise.all([add(mac.page, " Only Mac."), add(pc.page, " Only PC.")]);
    await Promise.all([mac.page.keyboard.press("Escape"), pc.page.keyboard.press("Escape")]);
    await mac.page.waitForTimeout(1600);
    for (let i = 0; i < 2; i++) for (const p of [mac.page, pc.page]) { await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await p.waitForTimeout(350); }
    for (const p of [mac.page, pc.page]) { const texts = (await p.locator('[data-card-text][role="textbox"]').allInnerTexts()).join("\n"); expect(texts).toContain("Only Mac."); expect(texts).toContain("Only PC."); await expect(p.locator('.bd-card[data-kind="draft"]')).toHaveCount(2); }
    await pc.page.screenshot({ path: `${OUT}/10-both.png` });
    // Stopping leaves the boards and the files where they are.
    const count = files.size; await options(mac.page); await mac.page.getByRole("button", { name: "Stop sharing here" }).click(); await expect(mac.page.getByRole("button", { name: "Choose a folder" })).toBeVisible(); expect(files.size).toBe(count);
    await mac.done(); await pc.done();
  },
  async canvas() {
    const { page, done } = await open();
    const at = (id) => node(page, id).evaluate((e) => new DOMMatrix(getComputedStyle(e).transform)).then((m) => [m.e, m.f]);
    const view = () => page.locator(".react-flow__viewport").evaluate((e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return { x: m.e, y: m.f, zoom: m.a }; });
    const before = await at("note"), box = await node(page, "note").boundingBox();
    await page.mouse.move(box.x + 30, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 90, box.y + 120, { steps: 6 }); await page.mouse.up();
    expect((await at("note"))[1] - before[1]).toBeGreaterThan(80);
    await saved(page); const moved = await at("note"); await page.reload(); await expect(page.locator(".react-flow__node")).toHaveCount(4); await page.waitForTimeout(300); expect(await at("note")).toEqual(moved);
    // Enter on a button of a picked note presses that button. It doesn't open the note.
    const spot = await node(page, "note").boundingBox(); await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height - 4); const remove = page.getByRole("button", { name: "Remove from the board" }); await remove.focus();
    // Other keys on a focused button leave the card alone.
    const stays = await at("note"); await page.keyboard.press("ArrowRight"); await page.keyboard.press("Backspace"); await page.waitForTimeout(80); await expect(node(page, "note")).toHaveCount(1); expect(await at("note")).toEqual(stays);
    await remove.focus(); await page.keyboard.press("Enter");
    await expect(node(page, "note")).toHaveCount(0); await page.keyboard.press("Meta+z"); await expect(node(page, "note")).toHaveCount(1); await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    // With nothing picked, Backspace does nothing. Safari's engine would go back a page.
    await page.evaluate(() => { document.activeElement?.blur(); window.stayed = true; }); await page.keyboard.press("Backspace"); await page.waitForTimeout(200); expect(await page.evaluate(() => window.stayed)).toBe(true); await expect(page.locator(".react-flow__node")).toHaveCount(4);
    // Scrolling over a reading moves the board. A pinch keeps the place under the pointer.
    const a = await view(); await page.mouse.move(600, 400); await page.mouse.wheel(30, 120); await page.waitForTimeout(80);
    const b = await view(); expect([Math.round(a.x - b.x), Math.round(a.y - b.y)]).toEqual([30, 120]);
    await page.keyboard.down("Control"); await page.mouse.wheel(0, 100); await page.keyboard.up("Control"); await page.waitForTimeout(80);
    const c = await view(); expect(c.zoom).toBeLessThan(b.zoom); const fixed = 600 - (await page.locator(".bd-canvas").boundingBox()).x; expect((fixed - c.x) / c.zoom).toBeCloseTo((fixed - b.x) / b.zoom, 0);
    await options(page); await page.getByRole("button", { name: "How Lumen works" }).click(); await page.waitForTimeout(500);
    await page.keyboard.press("Shift+Digit1"); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/7-lumen.png` });
    // Paste a long text and a picture.
    await page.evaluate(() => { const d = new DataTransfer(); d.setData("text/plain", "A pasted text.\n\n" + "It has some length. ".repeat(20)); window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d })); });
    await expect(page.locator('.bd-card[data-kind="reading"]').last()).toContainText("A pasted text.");
    await addPicture(page);
    await expect(page.locator(".bd-picture img")).toBeVisible();
    await saved(page); await page.reload(); await expect(page.locator(".bd-picture img")).toBeVisible();
    // A new note takes typing at once, also words with an n in them, and one left empty goes away without a trace.
    const notes = page.locator('.bd-card[data-kind="note"]'), had = await notes.count(), undo = page.getByRole("button", { name: /take back/i }), last = await undo.getAttribute("aria-label");
    await page.keyboard.press("n"); await expect(notes).toHaveCount(had + 1); await page.keyboard.press("Escape"); await expect(notes).toHaveCount(had); await expect(undo).toHaveAttribute("aria-label", last);
    await page.keyboard.press("n"); await page.keyboard.type("Nine new nouns."); await page.keyboard.press("Escape"); await expect(notes).toHaveCount(had + 1); await expect(notes.last()).toContainText("Nine new nouns.");
    // Out to the rest of Lumen right after a change, and back. Nothing is lost on the way.
    await page.keyboard.press("n"); await page.keyboard.type("Written just before leaving."); await rail(page, "Today");
    await rail(page, "Boards"); await page.locator(".board-tile").first().click();
    await expect(page.getByText("Written just before leaving.")).toBeVisible();
    // Taking a board away can be undone from the same list.
    await options(page); await page.getByRole("button", { name: "Remove", exact: true }).click(); await expect(page.getByRole("heading", { name: "Boards", level: 1 })).toBeVisible(); await expect(page.locator("#workspace-sidebar")).not.toContainText("How Lumen works");
    await page.getByText("Removed (1)").click(); await page.getByRole("button", { name: /How Lumen works/ }).click(); await expect(named(page)).toHaveText("How Lumen works");
    await done();
  },
  async today() {
    // Lumen opens at Today. A board is one step away and one step back, by its tile, by the sidebar and by the search.
    const { page, done } = await open(1440, 900, undefined, false), panel = page.getByRole("region", { name: "Boards", exact: true }), title = page.getByRole("heading", { name: "Today", level: 1 });
    await expect(title).toBeVisible(); await expect(panel).toContainText("A board holds something you read");
    await panel.getByRole("button", { name: "New board" }).click(); await page.getByRole("textbox", { name: "Name" }).fill("River"); await page.keyboard.press("Enter");
    await expect(named(page)).toHaveText("River"); await page.keyboard.press("n"); await page.keyboard.type("First thought."); await page.keyboard.press("Escape");
    // The address follows the board, so opening the page again comes back to it.
    await saved(page); await page.reload(); await expect(named(page)).toHaveText("River"); await expect(page.getByText("First thought.")).toBeVisible();
    await options(page); await page.getByRole("button", { name: "Add the sample boards" }).click(); await options(page); await page.locator(".bd-panel").getByRole("button", { name: /才 and 就/ }).click(); await expect(named(page)).toHaveText("才 and 就");
    await saved(page); await page.reload(); await expect(named(page)).toHaveText("才 and 就");
    await rail(page, "Today"); await expect(title).toBeVisible();
    // Each tile says what waits on it, and the last one opened comes first.
    const tiles = panel.locator(".board-tile"); await expect(tiles).toHaveCount(4); await expect(tiles.first()).toContainText("才 and 就"); await expect(tiles.first()).toContainText("1 to go over");
    await page.waitForTimeout(200); await page.screenshot({ path: `${OUT}/11-today.png` });
    const scan = await new AxeBuilder({ page }).include(".today").withTags(["wcag2a", "wcag2aa"]).analyze(); expect(scan.violations.map((v) => v.id)).toEqual([]);
    await tiles.first().click(); await page.getByRole("button", { name: /Go over/ }).click(); await page.waitForTimeout(400); await page.keyboard.type("才"); await page.keyboard.press("Enter"); await expect(page.locator(".bd-verdict")).toHaveText("Right");
    await page.keyboard.press("Enter"); await page.getByRole("button", { name: "Done" }).click(); await rail(page, "Today"); await expect(tiles.first()).toContainText("4 cards");
    await page.keyboard.press("Meta+k"); await page.getByRole("textbox", { name: "Search commands and titles" }).fill("river pro"); await page.keyboard.press("Enter"); await expect(named(page)).toHaveText("Application: river project");
    await rail(page, "Today"); await rail(page, "Boards"); await expect(page.locator(".board-tile").first()).toContainText("Application: river project"); await page.locator("#workspace-sidebar").getByRole("button", { name: "Application: river project" }).click(); await expect(named(page)).toHaveText("Application: river project");
    await done();
  },
  async pen() {
    const { page, done } = await open(), lines = (id) => page.locator(`.react-flow__node[data-id="${id}"] [data-ink]`), sketches = page.locator('.react-flow__node:has([data-kind="sketch"])');
    const line = async (points, wait = 1600) => { await page.waitForTimeout(wait); await page.mouse.move(...points[0]); await page.mouse.down(); for (const p of points.slice(1)) await page.mouse.move(...p, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(50); };
    const ring = (b, by = 6) => { const x = (b.x1 + b.x2) / 2, w = (b.x2 - b.x1) / 2 + by; return Array.from({ length: 21 }, (_, i) => [x + w * Math.cos(i * 0.32), b.y1 + 16 * Math.sin(i * 0.32)]); };
    /** How far the middle of a stroke is from the middle of some words, as drawn. */
    const off = async (nth, words) => { const b = await boxOf(page, "train", words), s = await lines("train").nth(nth).boundingBox(); return [Math.abs(s.x + s.width / 2 - (b.x1 + b.x2) / 2), Math.abs(s.y + s.height / 2 - b.y1)]; };
    const near = async (nth, words, most) => { const [x, y] = await off(nth, words); expect(x).toBeLessThan(most[0]); expect(y).toBeLessThan(most[1]); };
    await page.keyboard.press("p"); await page.keyboard.press("2");
    await line(ring(await boxOf(page, "train", "睡着"))); await expect(lines("train")).toHaveCount(1); await near(0, "睡着", [3, 3]);
    await page.keyboard.press("4"); const m = await boxOf(page, "train", "两点"); await line([[m.x1, m.y1], [m.x2, m.y1]]); await expect(lines("train")).toHaveCount(2);
    // On empty board the lines make a sketch, and the next ones close by join it.
    await page.keyboard.press("1"); await line([[1080, 690], [1130, 650], [1180, 700], [1240, 640]]); await line([[1080, 720], [1240, 716]], 0); await line([[1160, 735], [1161, 760]]);
    await expect(sketches).toHaveCount(1); await expect(sketches.locator("[data-ink]")).toHaveCount(3); await expect(lines("train")).toHaveCount(2);
    await page.screenshot({ path: `${OUT}/12-pen.png` });
    // The eraser takes whole lines, and one step brings them back.
    await page.keyboard.press("e"); await line([[1100, 712], [1100, 730]], 0); await expect(sketches.locator("[data-ink]")).toHaveCount(2); await page.keyboard.press("Meta+z"); await expect(sketches.locator("[data-ink]")).toHaveCount(3);
    await page.keyboard.press("Escape"); await expect(page.locator(".bd-pen-sheet")).toHaveCount(0);
    // A sketch moves by its lines. Between them the board is still in reach.
    const was = await sketches.boundingBox(); expect(await page.evaluate(() => document.elementFromPoint(1130, 690).className.toString())).toContain("react-flow__pane");
    await page.mouse.move(1160, 718); await page.mouse.down(); await page.mouse.move(1130, 668, { steps: 30 }); await page.mouse.up(); await page.waitForTimeout(80);
    const is = await sketches.boundingBox(); expect(Math.abs(was.x - is.x - 30)).toBeLessThan(5); expect(Math.abs(was.y - is.y - 50)).toBeLessThan(5);
    // Ink stays on its words when the card is moved, made narrow, zoomed and opened again.
    await page.keyboard.press("Escape"); const name = await node(page, "train").locator(".bd-title span").boundingBox();
    await page.mouse.move(name.x + 40, name.y + 8); await page.mouse.down(); await page.mouse.move(name.x + 70, name.y + 40, { steps: 4 }); await page.mouse.up(); await near(0, "睡着", [3, 3]);
    const grip = await page.locator(".bd-resize").boundingBox(); await page.mouse.move(grip.x + grip.width / 2, grip.y + 200); await page.mouse.down(); await page.mouse.move(grip.x - 146, grip.y + 200, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150);
    await near(0, "睡着", [4, 4]); await near(1, "两点", [6, 4]);
    await page.keyboard.press("Meta+-"); await page.waitForTimeout(250); await near(0, "睡着", [4, 4]);
    await saved(page); await page.reload(); await expect(lines("train")).toHaveCount(2); await page.waitForTimeout(400); await near(0, "睡着", [4, 4]); await near(1, "两点", [6, 4]); await expect(sketches.locator("[data-ink]")).toHaveCount(3);
    // On a picture the ink grows with the picture.
    await page.keyboard.press("Meta+0"); await addPicture(page); await expect(page.locator(".bd-picture img")).toBeVisible(); await page.waitForTimeout(400);
    const picture = page.locator('.react-flow__node:has([data-kind="picture"])'), frame = () => page.locator("[data-card-picture]").boundingBox(), f = await frame(), inked = picture.locator("[data-ink]");
    await page.keyboard.press("p"); await line([[f.x + f.width * 0.25, f.y + f.height * 0.5], [f.x + f.width * 0.75, f.y + f.height * 0.5]]); await expect(inked).toHaveCount(1); await page.keyboard.press("p");
    const part = async () => { const f = await frame(), s = await inked.boundingBox(); return [(s.x + s.width / 2 - f.x) / f.width, (s.y + s.height / 2 - f.y) / f.height, s.width / f.width]; }, before = await part();
    const label = await picture.locator(".bd-title span").boundingBox(); await page.mouse.click(label.x + 20, label.y + 6); const edge = await page.locator(".bd-resize").boundingBox(); await page.mouse.move(edge.x + edge.width / 2, edge.y + 60); await page.mouse.down(); await page.mouse.move(edge.x + 110, edge.y + 60, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(150);
    expect((await frame()).width).toBeGreaterThan(f.width + 60); (await part()).forEach((v, i) => expect(Math.abs(v - before[i])).toBeLessThan(0.02));
    // Everything about the pen works with the mouse alone, and pressing its buttons draws nothing.
    const all = page.locator("[data-ink]"), had = await all.count(), bar = page.getByRole("toolbar", { name: "Pen" }), sheet = page.locator(".bd-pen-sheet"); await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Pen", exact: true }).click(); await bar.getByRole("button", { name: "Blue pen" }).click(); await line([[240, 640], [300, 660]]); await expect(all).toHaveCount(had + 1); await expect(page.locator('[data-ink][data-color="blue"]')).toHaveCount(1);
    await page.getByRole("button", { name: /^Take back/ }).click(); await expect(all).toHaveCount(had); await page.getByRole("button", { name: /^Do again/ }).click(); await expect(all).toHaveCount(had + 1);
    const still = await page.locator(".react-flow__viewport").evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).f); await page.mouse.move(270, 500); await page.mouse.wheel(0, 90); await page.waitForTimeout(80); expect(Math.round(still - await page.locator(".react-flow__viewport").evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).f))).toBe(90);
    await bar.getByRole("button", { name: "Eraser" }).click(); await line([[270, 540], [270, 580]], 0); await expect(all).toHaveCount(had);
    await bar.getByRole("button", { name: "Done" }).click(); await expect(sheet).toHaveCount(0); await expect(all).toHaveCount(had);
    // Two fingers move the board and draw nothing. After a stylus, one finger moves it too.
    await page.keyboard.press("Escape"); await page.keyboard.press("p"); const count = await page.locator("[data-ink]").count(), view = () => page.locator(".react-flow__viewport").evaluate((e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return [m.e, m.f, m.a]; });
    const press = (type, id, kind, x, y) => page.evaluate(([type, id, kind, x, y]) => document.querySelector(".bd-pen-sheet").dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: kind, clientX: x, clientY: y, button: type === "pointermove" ? -1 : 0, isPrimary: id === 1 })), [type, id, kind, x, y]);
    const a = await view(); for (const s of [["pointerdown", 1, "touch", 500, 700], ["pointerdown", 2, "touch", 700, 700], ["pointermove", 1, "touch", 520, 740], ["pointermove", 2, "touch", 720, 740], ["pointerup", 1, "touch", 520, 740], ["pointerup", 2, "touch", 720, 740]]) await press(...s);
    const b = await view(); expect([b[0] - a[0], b[1] - a[1]].map(Math.round)).toEqual([20, 40]); expect(b[2]).toBeCloseTo(a[2], 2); await expect(page.locator("[data-ink]")).toHaveCount(count);
    for (const s of [["pointerdown", 5, "pen", 300, 800], ["pointermove", 5, "pen", 340, 790], ["pointerup", 5, "pen", 340, 790]]) await press(...s); await expect(page.locator("[data-ink]")).toHaveCount(count + 1);
    for (const s of [["pointerdown", 1, "touch", 500, 700], ["pointermove", 1, "touch", 510, 690], ["pointerup", 1, "touch", 510, 690]]) await press(...s); await expect(page.locator("[data-ink]")).toHaveCount(count + 1); expect(Math.round((await view())[0] - b[0])).toBe(10);
    await done();
  },
  async pdf() {
    const { page, done } = await open(1440, 900, undefined, false), { start, add } = await withPdfs(page);
    const marked = (name) => page.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => ({ text: r.toString(), printed: !!r.startContainer.parentElement?.closest(".bd-page") })), name), view = (name) => page.getByRole("group", { name: "Show as" }).getByRole("button", { name, exact: true });
    const inked = () => page.locator(".bd-page canvas").first().evaluate((c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let blue = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 2] > d[i] + 80) blue++; return blue; });
    await start("Harbor"); await add("columns");
    // The page is there as printed, figure and all, and its text has whole paragraphs.
    await expect(page.locator(".bd-page .textLayer")).toHaveCount(1); await expect.poll(inked).toBeGreaterThan(2000);
    const id = await page.locator("[data-card-pages]").getAttribute("data-card-pages"), own = await page.locator(`[data-card-text="${id}"]`).evaluate((e) => [...e.querySelectorAll("p")].map((p) => p.textContent));
    expect(own).toContain("The harbor board kept two ledgers all winter, and nobody asked why the totals disagreed. The clerk who kept the second book was never asked to explain the missing barrels, although every member of the board had seen the empty shed.");
    // Words picked on the page, across a line's end, are the same words in the text.
    const from = await boxOf(page, id, "nobody asked why"), to = await boxOf(page, id, "kept the second book");
    await page.mouse.move(from.x1 + 1, from.y1); await page.mouse.down(); await page.mouse.move(to.x1 + 30, to.y1, { steps: 4 }); await page.mouse.move(to.x2 - 1, to.y2, { steps: 4 }); await page.mouse.up();
    await page.locator(".bd-composer textarea").fill("Why did nobody ask?"); await page.keyboard.press("Enter"); await expect(page.locator('.bd-card[data-kind="note"]')).toContainText("Why did nobody ask?");
    expect((await marked("bd-you"))[0]).toMatchObject({ printed: true }); await page.screenshot({ path: `${OUT}/16-pdf-page.png` });
    await view("Text").click(); await expect(page.locator(".bd-page")).toHaveCount(0); await page.waitForTimeout(150);
    expect(await marked("bd-you")).toEqual([{ text: "nobody asked why the totals disagreed. The clerk who kept the second book", printed: false }]);
    await view("Page").click(); await expect.poll(async () => (await marked("bd-you"))[0]?.printed).toBe(true);
    // Hiding words makes a question, and the page covers them while it is asked.
    await pointAt(page, id, "seen the empty shed"); await page.getByRole("button", { name: "Hide it" }).click(); const asks = page.locator('.bd-card[data-kind="question"]');
    await expect(asks).toContainText("although every member of the board had"); await page.locator(".react-flow__pane").click({ position: { x: 40, y: 700 } }); await page.keyboard.press("g");
    await expect.poll(async () => (await marked("bd-hide"))[0]).toEqual({ text: "seen the empty shed", printed: true }); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/17-pdf-asked.png` });
    // The words lie exactly over their picture: around a cover there is no ink of them left to read.
    const b = await page.evaluate(() => { const r = [...CSS.highlights.get("bd-hide")][0].getClientRects()[0], c = document.querySelector(".bd-page canvas"), p = c.getBoundingClientRect(), k = c.width / p.width, x = c.getContext("2d");
      const dark = (l, t, w, h) => { const d = x.getImageData((l - p.left) * k, (t - p.top) * k, w * k, h * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 120) n++; return n; };
      return { under: dark(r.left, r.top, r.width, r.height), below: dark(r.left, r.bottom, r.width, 2), above: dark(r.left, r.top - 2, r.width, 2) }; });
    expect(b.under).toBeGreaterThan(300); expect(b.above + b.below).toBeLessThan(b.under / 25);
    await page.keyboard.type("seen the empty shed"); await page.keyboard.press("Enter"); await expect(asks).toContainText("Right"); await page.keyboard.press("Enter"); await page.getByRole("button", { name: "Done" }).click(); await saved(page);
    // The pen holds on to the words of the page, in either view.
    await page.keyboard.press("p"); const w = await boxOf(page, id, "north steps"); await page.mouse.move(w.x1, w.y1 + 11); await page.mouse.down(); await page.mouse.move(w.x2, w.y2 + 11, { steps: 5 }); await page.mouse.up(); await page.getByRole("button", { name: "Done" }).click();
    const near = async () => { const [b, i] = await Promise.all([boxOf(page, id, "north steps"), page.locator("[data-ink]").boundingBox()]); return Math.hypot(b.x1 - i.x, b.y1 + 11 - i.y); }; expect(await near()).toBeLessThan(14); await view("Text").click(); await page.waitForTimeout(250); expect(await near()).toBeLessThan(22); await view("Page").click();
    // The file is in the library once, however often it is added, and the board comes back the way it was left.
    await add("columns"); await expect(page.locator("[data-card-pages]")).toHaveCount(2); await saved(page); await page.getByRole("button", { name: /^Take back: add a reading/ }).click(); await saved(page); await page.reload(); await page.locator(".bd-canvas").waitFor(); await page.waitForTimeout(400); await page.keyboard.press("Shift+Digit1"); await expect(page.locator(".bd-page .textLayer")).toHaveCount(1); await expect.poll(async () => (await marked("bd-you")).length).toBe(2);
    await rail(page, "Library"); await page.getByRole("button", { name: /^Sources · / }).click(); await expect(page.locator(".source-card", { hasText: "columns" })).toHaveCount(1); await expect(page.locator(".source-card", { hasText: "columns" })).toContainText("PDF");
    await done();
  },
  async pdfOthers() {
    const { page, done } = await open(1440, 900, undefined, false), { start, add } = await withPdfs(page);
    // Chinese: the word under the pointer, read in its whole sentence though the page breaks it into lines.
    await start("Zhongwen"); await add("chinese"); await expect(page.locator(".bd-page .textLayer")).toHaveCount(1); await expect(page.locator(".bd-title")).toHaveText("两本账本"); const zh = await page.locator("[data-card-pages]").getAttribute("data-card-pages");
    const word = await boxOf(page, zh, "仓库"); await expect(async () => { await page.mouse.move(word.x1 - 40, word.y1 + 200); await page.mouse.move(word.x1 + 4, word.y1); await expect(page.locator(".bd-hover-card")).toContainText("cāng kù", { timeout: 700 }); }).toPass({ timeout: 9000 });
    await page.screenshot({ path: `${OUT}/18-pdf-chinese.png` }); await page.keyboard.press("b"); await expect(page.locator('.bd-card[data-kind="word"]')).toContainText("仓库"); await page.locator('.bd-card[data-kind="word"] button').first().click(); await expect(page.locator('.bd-card[data-kind="word"]')).toContainText("没有人问过为什么两本的数字不一样，虽然大家都看见仓库是空的。");
    // A scan has no words, so its pages come as pictures, and one step takes them back.
    await start("Scan"); await add("scan"); await expect(page.locator('.bd-card[data-kind="picture"]')).toHaveCount(2); await expect(page.locator(".bd-said")).toContainText("This PDF is a scan"); await page.getByRole("button", { name: /^Take back: add a scan/ }).click(); await expect(page.locator(".bd-card")).toHaveCount(0);
    await done();
  },
  async access() {
    const { page, done } = await open();
    const scan = async (name) => { const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze(); expect(r.violations.map((v) => `${name}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]); };
    await scan("board");
    await pointAt(page, "train", "睡着"); await scan("composer"); await page.keyboard.press("Escape");
    await page.locator(".bd-ai").click(); await page.waitForTimeout(300); await scan("AI panel"); await page.keyboard.press("Escape");
    await options(page); await scan("boards"); await page.keyboard.press("Escape"); await page.keyboard.press("p"); await scan("pen");
    await done();
    const small = await open(390, 800); await small.page.screenshot({ path: `${OUT}/8-phone.png` });
    // Nothing in the bottom bar is cut off.
    expect(await small.page.locator('.bd-bar[data-at="bottom"]').evaluate((bar) => { const r = bar.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && bar.scrollWidth <= bar.clientWidth && [...bar.querySelectorAll("button, b")].every((x) => x.getBoundingClientRect().right <= r.right); })).toBe(true);
    // Nor do the two bars at the top cover each other, with a long name, AI on and a save under way.
    await options(small.page); await small.page.getByRole("button", { name: /river project/ }).click(); await small.page.locator(".bd-ai").click(); await small.page.getByRole("button", { name: "Turn on AI" }).click(); await small.page.keyboard.press("Escape"); await expect(small.page.locator(".bd-ai")).toHaveText("AI: feedback only");
    await small.page.keyboard.press("n"); await small.page.keyboard.type("On the phone.");
    const [left, right] = await Promise.all([".trail [data-last]", ".bd-top"].map((x) => small.page.locator(x).boundingBox())); await small.page.screenshot({ path: `${OUT}/13-phone-saving.png` }); expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    // On the phone the pen is left by its button, and Today is in reach with the pen on.
    await small.page.keyboard.press("Escape"); const pen = small.page.getByRole("button", { name: "Pen", exact: true }); await pen.click(); await small.page.getByRole("button", { name: "Done" }).click(); await expect(small.page.locator(".bd-pen-sheet")).toHaveCount(0); await pen.click();
    await small.page.locator(".open-tabs").getByRole("button", { name: "Today", exact: true }).click(); await expect(small.page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible(); await small.done();
  },
};
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(parts);
const results = await Promise.allSettled(wanted.map((name) => parts[name]()));
results.forEach((r, i) => console.log(`${r.status === "fulfilled" ? "PASS" : "FAIL"} ${wanted[i]}${r.status === "rejected" ? "\n" + String(r.reason?.message ?? r.reason).slice(0, 1200) + "\n" + (String(r.reason?.stack).match(/board-proof\.mjs:\d+:\d+/g) ?? []).join(" ") : ""}`));
await browser.close(); server.kill();
process.exit(results.some((r) => r.status === "rejected") ? 1 : 0);
