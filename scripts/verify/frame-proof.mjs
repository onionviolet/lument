// Browser proof of the frame: tabs, the path, the rail and panel, and one study session from Today to finished.
// Made-up samples in isolated contexts, on its own port. Run: node scripts/verify/frame-proof.mjs [part ...]   Parts run side by side.
import { chromium, webkit } from "playwright";
import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { madePdfs } from "./pdf-made.mjs";

const port = Number(process.env.LUMEN_PROOF_PORT || 5194), origin = `http://127.0.0.1:${port}`, OUT = process.env.LUMEN_PROOF_OUT || "work/proof-output/frame";
if (port === 5173) throw new Error("Refusing to use the real-data origin port 5173.");
await mkdir(OUT, { recursive: true });
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
for (let i = 0; i < 60; i++) { try { if ((await fetch(origin)).ok) break; } catch { /* not up yet */ } await sleep(200); }
const safari = process.env.LUMEN_PROOF_BROWSER === "webkit", browser = safari ? await webkit.launch({ headless: true }) : await chromium.launch({ headless: true, channel: "chrome" });

async function open(width = 1440, height = 900, look = "dark") {
  // WebKit stores no files in a private window, so there each page gets a throwaway profile of its own.
  const dir = safari && await mkdtemp(join(tmpdir(), "lumen-frame-proof-")), size = { viewport: { width, height }, timezoneId: "America/New_York" };
  const context = dir ? await webkit.launchPersistentContext(dir, { headless: true, ...size }) : await browser.newContext(size), problems = [];
  await context.addInitScript((look) => { if (!localStorage.getItem("lumen.look.v1")) localStorage.setItem("lumen.look.v1", look); }, look);
  const visit = async () => {
    const page = await context.newPage(); page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => { if (!/^ResizeObserver loop/.test(e.message)) problems.push(e.message); });
    page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
    await page.goto(origin); await saved(page); return page;
  };
  return { page: await visit(), visit, done: async () => { expect(problems).toEqual([]); await context.close(); if (dir) await rm(dir, { recursive: true, force: true }); } };
}
const saved = async (page) => { await page.waitForTimeout(500); await expect(page.locator(".save-bar")).toHaveText("Saved on this device"); };
const rail = (page, name) => page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name, exact: true }).click();
const tabs = (page) => page.locator(".open-tabs .tab-name");
const here = (page) => page.locator(".trail [data-last]");
const names = (page) => tabs(page).evaluateAll((all) => all.map((b) => b.querySelector(".tab-label").textContent));
const top = (page) => page.evaluate(() => Math.round(scrollY));
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);

/** The sample course that holds a reading and a set under one name. */
const samples = (page) => page.evaluate(async () => { const { load } = await import("/src/db.ts"), w = await load(), t = "Claims, evidence and interpretation", by = (all) => all.find((x) => x.title === t); return { title: t, c: by(w.courses).id, s: by(w.sources).id, set: by(w.sets).id }; });
const library = async (page) => (await saved(page), page.evaluate(async () => { const { load } = await import("/src/db.ts"), w = await load(); return { notes: w.notes, boards: w.boards ?? [], hidden: (w.questionCollections ?? []).filter((c) => c.id.startsWith("reading:")).flatMap((c) => c.items), sources: w.sources.map((s) => ({ id: s.id, title: s.title })) }; }));
/** Picks words the way a person does: press, drag, let go. */
async function drag(page, inside, words, noted = true) {
  await expect(page.locator(inside)).toBeVisible();
  const at = await page.evaluate(([inside, words]) => {
    const walk = document.createTreeWalker(document.querySelector(inside), NodeFilter.SHOW_TEXT); let n;
    while ((n = walk.nextNode())) { const i = n.data.indexOf(words); if (i < 0) continue; n.parentElement.scrollIntoView({ block: "center" }); const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + words.length); const all = [...r.getClientRects()], a = all[0], b = all.at(-1); return [a.left + 1, a.top + a.height / 2, b.right - 1, b.top + b.height / 2]; }
  }, [inside, words]);
  if (!at) throw new Error(`“${words}” is not on the page`);
  await page.mouse.move(at[0], at[1]); await page.mouse.down(); await page.mouse.move(at[2], at[3], { steps: 6 }); await expect(box(page)).toHaveCount(0).catch(async (e) => { await page.screenshot({ path: `${OUT}/drag.png` }); throw e; }); await page.mouse.up(); if (noted) await expect(box(page)).toBeVisible();
}
const box = (page) => page.getByRole("dialog", { name: "Write about these words" });
const marked = (page, name) => page.evaluate((name) => [...(CSS.highlights.get(name) ?? [])].map((r) => r.toString()), name);
/** Starts on a set from Today, with one press. */
async function learn(page) {
  await page.getByRole("button", { name: /^Practice / }).first().click();
  await expect(page.locator(".practice-card, .flashcard").first()).toBeVisible();
}
/** Answers the card on the screen the way it asks for, then moves on. */
async function answer(page) {
  const main = page.locator("main"), next = main.getByRole("button", { name: /^Continue( ·.*)?$/ });
  await expect(main.locator(".practice-card, .flashcard").first()).toBeVisible();
  if (!await next.count()) {
    if (await main.locator(".flashcard").count()) await main.getByRole("button", { name: "I know this" }).click();
    else if (await main.locator(".choices").count()) await main.locator(".choice").first().click();
    else { await saved(page); await page.screenshot({ path: `${OUT}/answer.png` }); await main.getByLabel("Your answer").fill(await page.evaluate(async () => { const { load } = await import("/src/db.ts"), w = await load(), s = w.sessions.find((x) => !x.done), q = s.questions[s.index]; return q.accepted?.[0] ?? q.expected; })); await main.getByRole("button", { name: "Check answer" }).click(); }
  }
  await next.click().catch(async (e) => { await page.screenshot({ path: `${OUT}/stuck.png` }); throw e; });
}

const parts = {
  async tabs() {
    // A reading, a board and practice, each left somewhere in the middle.
    const { page, visit, done } = await open(1200, 620);
    await page.getByRole("button", { name: /^Read / }).first().click(); await expect(page.locator(".reader-content, .source-body, article").first()).toBeVisible();
    const reading = await here(page).textContent(); await page.waitForTimeout(300);
    await page.mouse.move(700, 400); await page.mouse.wheel(0, 260); await page.waitForTimeout(300); const readAt = await top(page); expect(readAt).toBeGreaterThan(80);
    await rail(page, "Boards"); await page.getByRole("button", { name: "Look at the sample boards" }).click(); await expect(page.locator(".react-flow__node")).toHaveCount(4); await page.waitForTimeout(400);
    const board = await here(page).textContent(); await page.mouse.move(300, 450); await page.mouse.wheel(0, 140); await page.waitForTimeout(500);
    const view = () => page.locator(".react-flow__viewport").evaluate((e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return [m.e, m.f, m.a * 100].map(Math.round); }), boardAt = await view();
    await rail(page, "Today"); await learn(page); await answer(page); await page.waitForTimeout(300);
    const text = () => page.locator("main").innerText(), practice = await here(page).textContent(), at = await text(); await saved(page);
    const all = await names(page); expect(all[0]).toBe("Today"); for (const n of [reading, board]) expect(all).toContain(n);
    const tab = (name, kind) => page.locator(".open-tabs").getByRole("button", { name: `${name} , ${kind}`, exact: true });
    const check = async () => {
      await tab(reading, "reading").click(); await expect(here(page)).toHaveText(reading); await page.waitForTimeout(500); expect(Math.abs(await top(page) - readAt)).toBeLessThan(4);
      await tab(board, "board").click(); await expect(page.locator(".react-flow__node")).toHaveCount(4); await page.waitForTimeout(500); const now = await view(); now.forEach((v, i) => expect(Math.abs(v - boardAt[i])).toBeLessThan(3));
      await page.locator('.tab[data-kind="cards"] .tab-name').click(); await expect(here(page)).toHaveText(practice); await page.waitForTimeout(300); expect(await text()).toBe(at);
    };
    await check(); await page.screenshot({ path: `${OUT}/tabs.png` });
    // The same after a reload, which comes back to the tab that was open.
    await saved(page); await page.reload(); await saved(page); expect(await names(page)).toEqual(all); await expect(here(page)).toHaveText(practice); await check();
    // Closed and opened again it starts at Today, with every tab still there.
    await saved(page); await page.close(); const again = await visit(); await expect(again.getByRole("heading", { name: "Today", level: 1 })).toBeVisible(); expect(await names(again)).toEqual(all);
    await again.locator('.tab[data-kind="reading"] .tab-name').click(); await again.waitForTimeout(600); expect(Math.abs(await top(again) - readAt)).toBeLessThan(4);
    // Closing one goes to its neighbor. Today can't be closed.
    await again.locator('.tab[data-kind="reading"] .tab-close').first().click(); expect(await names(again)).toHaveLength(all.length - 1); await expect(again.locator(".open-tabs [aria-current=page]")).toHaveCount(1); await expect(again.getByRole("button", { name: "Close Today" })).toHaveCount(0);
    await done();
  },
  async same() {
    // A course, its reading and its cards under one name say which is which. A name nobody shares stays as it is.
    const { page, done } = await open(), it = await samples(page), says = () => page.locator(".open-tabs .tab").evaluateAll((all) => all.map((t) => t.querySelector(".tab-kind")?.textContent ?? ""));
    await go(page, "#page=courses&course=" + it.c); await expect(here(page)).toHaveText(it.title); await expect.poll(says).toEqual(["", ""]);
    await go(page, "#page=sources&source=" + it.s); await expect.poll(says).toEqual(["", "Course", "Reading"]); await go(page, "#page=set&set=" + it.set); await expect.poll(says).toEqual(["", "Course", "Reading", "Cards"]); expect((await names(page)).slice(1)).toEqual([it.title, it.title, it.title]);
    await go(page, "#page=settings"); await expect.poll(says).toEqual(["", "Course", "Reading", "Cards", ""]); await page.screenshot({ path: `${OUT}/same.png` });
    await page.getByRole("button", { name: `Close ${it.title}, cards`, exact: true }).click(); await page.getByRole("button", { name: `Close ${it.title}, course`, exact: true }).click(); await expect.poll(says).toEqual(["", "", ""]); await done();
  },
  async session() {
    // One real session. Learn a set, come back when it is due, and work from Today to finished.
    const { page, done } = await open();
    const work = async () => { for (let i = 0; i < 60 && !await page.locator(".result-hero").count(); i++) { await answer(page); await page.waitForTimeout(60); } await expect(page.getByText("Session saved")).toBeVisible(); };
    await learn(page); await work(); await page.screenshot({ path: `${OUT}/session-first.png` });
    await page.getByRole("button", { name: "Back to Today" }).first().click(); await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
    await saved(page); await page.clock.setFixedTime(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)); await page.reload(); await saved(page);
    await rail(page, "Today"); await expect(page.getByRole("heading", { name: "Next up" })).toBeVisible(); const first = page.locator(".today-next-list > li").first(); await expect(first).toContainText(/due/i); await page.screenshot({ path: `${OUT}/session-due.png` });
    await first.getByRole("button").first().click(); await expect(page.getByRole("heading", { name: "Today", level: 1 })).toHaveCount(0); await work(); await page.screenshot({ path: `${OUT}/session-end.png` });
    // The end always leads somewhere, and Today no longer asks for it.
    const back = page.getByRole("button", { name: /Return to Today|Back to Today/ }).first(); await back.click(); await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible(); await expect(page.getByText("Nothing is due now.")).toBeVisible();
    await done();
  },
  async path() {
    // Everywhere it is clear which course and which thing this is, and going up ends at Today.
    const { page, done } = await open(), ids = await samples(page);
    const steps = () => page.locator(".trail li").evaluateAll((all) => all.map((x) => x.textContent.replace("/", "").trim()).filter(Boolean));
    await go(page, `#page=sources&course=${ids.c}&source=${ids.s}`); await expect(here(page)).toHaveText(ids.title); expect(await steps()).toEqual(["Courses", ids.title, "Readings", ids.title]);
    await expect(page.locator("#workspace-sidebar [aria-current=page]").last()).toContainText(ids.title); expect(await page.title()).toContain(ids.title);
    await go(page, `#page=set&set=${ids.set}`); await expect(here(page)).toHaveText(ids.title); expect(await steps()).toContain(ids.title);
    for (const [hash, name] of [["#page=quiz", "Questions"], ["#page=sources", "Sources & notes"], ["#page=stats", "Progress"], ["#page=settings", "Settings"], ["#page=trash", "Recently deleted"], ["#page=file-study", "File study"], ["#board", "Boards"]]) { await go(page, hash); await expect(here(page)).toHaveText(name); }
    // One step up at a time, by the button and by the keys, from the deepest place to the top.
    await go(page, `#page=setup&set=${ids.set}&mode=Learn`); await expect(here(page)).toHaveText("Choose how"); const walk = [];
    for (let i = 0; i < 8 && await page.getByRole("button", { name: /^Up to / }).count(); i++) { walk.push(await page.getByRole("button", { name: /^Up to / }).getAttribute("aria-label")); if (i % 2) await page.keyboard.press("Meta+ArrowUp"); else await page.getByRole("button", { name: /^Up to / }).click(); await page.waitForTimeout(250); }
    expect(walk[0]).toBe("Up to " + ids.title); expect(walk.at(-1)).toBe("Up to Today"); await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
    await done();
  },
  async keys() {
    const { page, done } = await open(); await rail(page, "Practice"); await rail(page, "Library");
    const focused = () => page.evaluate(() => { const e = document.activeElement; return (e.getAttribute("aria-label") || e.textContent || "").trim(); });
    // Straight to the page for someone without a mouse.
    await page.locator(".skip-link").focus(); await expect(page.locator(".skip-link")).toBeInViewport(); await page.keyboard.press("Enter"); await expect(page.locator("#main-content")).toBeFocused();
    // Arrows walk the tabs, Delete closes one, and the focus stays on the strip.
    await tabs(page).first().focus(); await page.keyboard.press("ArrowRight"); const before = await names(page), at = await focused(); expect(at).toContain(before[1]); await page.keyboard.press("End"); expect(await focused()).toContain(before.at(-1)); await page.keyboard.press("Home"); expect(await focused()).toContain("Today");
    await page.keyboard.press("End"); await page.keyboard.press("Delete"); await page.waitForTimeout(250); expect(await names(page)).toHaveLength(before.length - 1); expect(await page.evaluate(() => !!document.activeElement.closest(".open-tabs"))).toBe(true);
    // Anything on the frame shows where the focus is.
    for (const place of [".rail button", ".side-panel button", ".path-bar button", ".tab-name", ".strip-end button:visible:enabled"]) { const b = page.locator(place).first(); if (!await b.count()) continue; await b.focus(); await page.keyboard.press("Shift"); const ring = await b.evaluate((e) => { const s = getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2 || s.boxShadow !== "none"; }); expect([place, ring]).toEqual([place, true]); }
    // The search opens anything, in a tab of its own.
    await page.keyboard.press("Meta+k"); const field = page.getByRole("textbox", { name: "Search commands and titles" }); await expect(field).toBeFocused(); await field.fill("everyday"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await expect(here(page)).toContainText("Everyday Chinese");
    await done();
  },
  async fit() {
    // Nothing is cut off and nothing scrolls sideways, at every size and in both looks.
    const found = [];
    await Promise.all([[1440, 900, "dark"], [1100, 720, "light"], [1100, 800, "dark"], [820, 1000, "dark"], [390, 844, "light"], [320, 640, "dark"]].map(async ([width, height, look]) => {
      const { page, done } = await open(width, height, look), ids = await samples(page);
      for (const [name, hash] of Object.entries({ today: "#page=home", courses: "#page=courses", course: `#page=courses&course=${ids.c}`, reading: `#page=sources&course=${ids.c}&source=${ids.s}`, set: `#page=set&set=${ids.set}`, setup: `#page=setup&set=${ids.set}&mode=Learn`, edit: `#page=editor&set=${ids.set}`, questions: "#page=quiz", library: "#page=sources", cards: "#page=sets", decks: "#page=decks", make: "#page=questions", guides: "#page=guides", progress: "#page=stats", trash: "#page=trash", settings: "#page=settings", filestudy: "#page=file-study", board: "#board" })) {
        if (name === "board") { await go(page, "#board"); const samples = page.getByRole("button", { name: "Look at the sample boards" }); await page.waitForTimeout(500); if (await samples.count()) await samples.click(); }
        else         await go(page, hash); await page.waitForTimeout(500);
        for (const p of await page.evaluate(() => {
          const out = []; if (document.documentElement.scrollWidth > innerWidth + 1) out.push("scrolls sideways by " + (document.documentElement.scrollWidth - innerWidth));
          for (const b of document.querySelectorAll("button, a, h1, h2, h3, select, input:not([type=file], [type=range], [type=checkbox], [type=radio])")) {
            const r = b.getBoundingClientRect(), label = (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 40); if (!r.width || r.bottom < 0 || r.top > innerHeight || b.closest(".open-tabs, .side:not([data-open]), .react-flow, .skip-link, .sr-only, [aria-hidden=true]") || getComputedStyle(b).visibility === "hidden") continue;
            if (r.width <= 2 || b.classList.contains("skip-link")) continue;
            if (r.right > innerWidth + 1 || r.left < -1) { let p = b.parentElement; while (p && !/auto|scroll/.test(getComputedStyle(p).overflowX)) p = p.parentElement; if (!p || p === document.documentElement) out.push(`"${label}" runs off the side`); }
            // Words may end in an ellipsis on purpose. Anything else that doesn't fit is cut.
            if (b.tagName === "BUTTON" && b.scrollWidth > b.clientWidth + 2 && getComputedStyle(b).textOverflow !== "ellipsis" && ![...b.querySelectorAll("*")].some((x) => getComputedStyle(x).textOverflow === "ellipsis" || getComputedStyle(x).position === "absolute")) out.push(`"${label}" is cut`);
          }
          return out;
        })) found.push(`${width} ${name}: ${p}`);
        if (name === "board") for (const [a, b] of await page.locator(".bd-canvas").evaluate((c) => { const [a, b] = [...c.querySelectorAll('.bd-bar[data-at="bottom"], .bd-bar[data-at="bottom-right"]')].map((x) => x.getBoundingClientRect()); return [[Math.round(a.right), Math.round(b.width ? b.left : innerWidth)]]; })) if (a > b) found.push(`${width} board: the tools and the zoom cover each other`);
        // Every word can be read against what it lies on, in both looks.
        if (width > 1000) for (const v of (await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze()).violations) found.push(`${look} ${name}: ${v.nodes.map((n) => n.target.join(" ") + " " + (n.any[0]?.data?.contrastRatio ?? "")).slice(0, 3).join(" | ")}`);
      }
      // A reading has its own size, well above the controls.
      await go(page, `#page=sources&course=${ids.c}&source=${ids.s}`); await page.waitForTimeout(500);
      const read = await page.locator("main p").filter({ hasText: /\w+ \w+ \w+ \w+ \w+/ }).evaluateAll((all) => Math.max(...all.map((p) => parseFloat(getComputedStyle(p).fontSize)))); if (read < 17) found.push(`${width}: reading text is ${read}px`);
      await done();
    }));
    expect([...new Set(found)]).toEqual([]);
  },
  async phone() {
    // On a phone the rail and panel come from the side, and close by themselves once something is picked.
    const { page, done } = await open(390, 844), side = page.locator("#workspace-side"), toggle = page.getByRole("button", { name: "Toggle navigation" }), out = () => side.evaluate((e) => Math.round(e.getBoundingClientRect().right));
    await toggle.click(); await page.waitForTimeout(350); expect(await out()).toBeGreaterThan(200); await page.screenshot({ path: `${OUT}/phone-drawer.png` });
    const scan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze(); expect(scan.violations.map((v) => v.id + " " + v.nodes[0].target.join(" "))).toEqual([]);
    await page.keyboard.press("Escape"); await page.waitForTimeout(350); await expect(toggle).toHaveAttribute("aria-expanded", "false"); await expect(toggle).toBeFocused();
    await toggle.click(); await rail(page, "Practice"); await page.waitForTimeout(350); await expect(toggle).toHaveAttribute("aria-expanded", "false"); await expect(here(page)).toHaveText(/Cards|Questions/);
    for (const b of await page.locator(".strip button:visible, .path-bar button:visible").all()) { const r = await b.boundingBox(); if (r) expect(Math.max(r.height, r.width)).toBeGreaterThanOrEqual(24); }
    await done();
  },
  async look() {
    // One switch for dark and light: by mouse, by keyboard, on a phone, and the choice is still there next time.
    const now = (page) => page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor]), one = (page) => page.getByRole("button", { name: "Toggle theme" });
    const { page, done } = await open(1280, 800);
    await expect(one(page)).toHaveCount(1); await expect(page.locator(".strip .look-switch")).toBeVisible();
    const dark = await now(page); expect(dark[0]).toBe("dark"); await page.locator(".strip").screenshot({ path: `${OUT}/switch-dark.png` });
    await one(page).click(); const light = await now(page); expect(light[0]).toBe("light"); expect(light[1]).not.toBe(dark[1]); await page.mouse.move(400, 500); await page.waitForTimeout(250); await page.locator(".strip").screenshot({ path: `${OUT}/switch-light.png` });
    await page.reload(); await page.waitForTimeout(700); expect((await now(page))[0]).toBe("light");
    await one(page).focus(); await page.keyboard.press("Space"); expect((await now(page))[0]).toBe("dark"); await expect(one(page)).toBeFocused(); await page.keyboard.press("Enter"); expect((await now(page))[0]).toBe("light"); await page.keyboard.press("Enter");
    await rail(page, "Boards"); await expect(one(page)).toBeVisible(); await done();
    const phone = await open(390, 844); await expect(one(phone.page)).toHaveCount(0); await phone.page.getByRole("button", { name: "Toggle navigation" }).click(); await phone.page.waitForTimeout(350);
    await expect(one(phone.page)).toHaveCount(1); await phone.page.screenshot({ path: `${OUT}/switch-phone.png` }); const box = await one(phone.page).boundingBox(); expect(box.height).toBeGreaterThanOrEqual(40); const lefts = await phone.page.evaluate(() => [document.querySelector(".rail .look-switch > i"), [...document.querySelectorAll(".rail nav button svg")].at(-1)].map((x) => Math.round(x.getBoundingClientRect().left))); expect(Math.abs(lefts[0] - lefts[1])).toBeLessThanOrEqual(1);
    await one(phone.page).click(); expect((await now(phone.page))[0]).toBe("light"); await phone.done();
  },
  async course() {
    // A course leads with what to read or practice next, and Progress with what was really done.
    const { page, done } = await open(), it = await samples(page), course = "#page=courses&course=" + it.c, first = page.locator(".course-overview .today-next-list > li").first();
    await go(page, course); await expect(page.getByRole("heading", { name: "Start here" })).toBeVisible(); await first.getByRole("button", { name: /^Read / }).click(); await expect(here(page)).toHaveText(it.title); await expect(page.locator(".source-reader")).toBeVisible();
    await go(page, "#page=stats"); await expect(page.getByRole("heading", { name: "Your first session starts here" })).toBeVisible(); await expect(page.locator(".quiz-activity, .work-done")).toHaveCount(0);
    await go(page, course); await page.locator(".course-overview").getByRole("button", { name: /^Practice / }).click(); await expect(page.locator(".study-workspace")).toBeVisible();
    // Opened and left alone is not work done. One answer is.
    await go(page, "#page=stats"); await expect(page.locator(".work-done")).toHaveCount(0);
    await go(page, course); await expect(page.getByRole("heading", { name: "Next up" })).toBeVisible(); await first.getByRole("button", { name: /^Continue / }).click(); await answer(page);
    await go(page, "#page=stats"); const row = page.locator(".work-done li"); await expect(row).toHaveCount(1); await expect(row).toContainText(/Learn · [01] of 1 answer right/); await expect(page.locator(".quiz-activity")).toHaveCount(0);
    expect((await new AxeBuilder({ page }).include("main").analyze()).violations.map((v) => v.id), "progress").toEqual([]); await page.screenshot({ path: `${OUT}/progress.png` }); await row.getByRole("button").click(); await expect(page.locator(".study-workspace")).toBeVisible();
    await go(page, course); expect((await new AxeBuilder({ page }).include("main").analyze()).violations.map((v) => v.id), "course").toEqual([]); await page.screenshot({ path: `${OUT}/course.png` }); await done();
  },
  async gone() {
    // Deleting the very thing that is open leaves a page to stand on, and Undo brings it back.
    const { page, done } = await open(), it = await samples(page), undo = page.getByRole("button", { name: "Undo last change" });
    await go(page, "#page=courses&course=" + it.c); await page.getByText("Course options").click(); await page.getByRole("button", { name: "Delete course", exact: true }).click(); await page.getByRole("dialog").getByRole("button", { name: "Delete course", exact: true }).click();
    await expect(page.getByText(/^Course deleted\. Undo is in the top bar\./)).toBeVisible(); await expect(page.getByRole("heading", { level: 1, name: "Courses" })).toBeVisible(); await expect(page.locator("#workspace-sidebar").getByRole("button", { name: it.title })).toHaveCount(0);
    await undo.click(); await expect(page.getByRole("region", { name: "Your courses" }).getByRole("button", { name: it.title, exact: true }).first()).toBeVisible(); await done();
  },
  async start() {
    // One press starts, here and from Today. What you chose for a set is how it starts next time.
    const { page, done } = await open(), sessions = async () => (await saved(page), page.evaluate(async () => { const { load } = await import("/src/db.ts"); return (await load()).sessions; }));
    const start = page.getByRole("button", { name: "Start learn", exact: true }), card = page.locator(".practice-card, .flashcard").first();
    await learn(page); expect((await sessions()).map((s) => s.mode)).toEqual(["Learn"]); const set = "#page=set&set=" + (await sessions())[0].setIds[0];
    // Starting again before doing anything leaves nothing behind.
    await go(page, set); await start.click(); await expect(card).toBeVisible(); expect((await sessions()).length).toBe(1); await answer(page); await go(page, set); await expect(page.locator(".resume-bar")).toHaveCount(1);
    await page.screenshot({ path: `${OUT}/start-set.png` });
    await page.getByRole("button", { name: "Options", exact: true }).click(); await expect(here(page)).toHaveText("Choose how"); await page.getByLabel("Answer side").selectOption("definition"); await page.getByLabel("Session length").fill("2"); await page.screenshot({ path: `${OUT}/start-options.png` }); await start.click(); await expect(card).toBeVisible();
    await go(page, set); await start.click(); await expect(card).toBeVisible(); const last = (await sessions()).at(-1); expect([last.options.direction, last.questions.length, (await sessions()).length]).toEqual(["definition", 2, 2]);
    // Another way to practice is one press too, and it is the one offered next time.
    await go(page, set); await page.locator(".mode-grid button").filter({ hasText: "Flashcards" }).click(); await expect(page.locator(".flashcard")).toBeVisible(); await go(page, set); await expect(page.getByRole("button", { name: "Start flashcards", exact: true })).toBeVisible();
    // In the options the way can be changed without going back. A test always shows them first.
    await page.getByRole("button", { name: "Options", exact: true }).click(); await page.getByLabel("Way to practice").selectOption("Write"); await expect(page.getByRole("button", { name: "Start write" })).toBeVisible();
    await go(page, set); await page.locator(".mode-grid button").filter({ hasText: "Test" }).click(); await expect(page.getByRole("button", { name: "Start test" })).toBeVisible(); await done();
  },
  async guide() {
    // A guide comes from the sheet a class hands out: a PDF, a reading, or words pasted in. Nothing is made up and nothing to hand in is solved.
    const { review } = await madePdfs(), { page, done } = await open(), found = page.locator(".guide-import > [role=status]"), make = page.getByRole("button", { name: "Make study guide" });
    await go(page, "#page=guides"); await expect(make).toBeDisabled(); await page.screenshot({ path: `${OUT}/guide-empty.png`, fullPage: true });
    await page.getByLabel("Or paste it").fill("Whales are large."); await expect(found).toContainText("No numbered questions found"); await expect(make).toBeDisabled();
    await page.getByLabel("Guide file").setInputFiles({ name: "review.pdf", mimeType: "application/pdf", buffer: Buffer.from(review) });
    await expect(found).toHaveText("Found 4 questions in 2 parts, 3 with an answer to check, none with worked steps, 1 to hand in, left unsolved."); await expect(page.getByLabel("Or paste it")).toHaveValue(""); await page.screenshot({ path: `${OUT}/guide-found.png`, fullPage: true });
    await make.click(); await expect(page.getByRole("heading", { name: "Harbor Math Review", level: 1 })).toBeVisible(); const q3 = page.locator("#guide-item-Q3"), q4 = page.locator("#guide-item-Q4");
    await q3.getByRole("textbox").first().fill("Prime"); await q3.getByRole("button", { name: /^Check/ }).click(); await expect(q3).toContainText("Correct, by the printed key"); await expect(q4).toContainText("Lumen does not solve, key or check it"); await expect(page.locator("main")).not.toContainText("Not written yet");
    await page.screenshot({ path: `${OUT}/guide-open.png`, fullPage: true }); await expect(page.locator("main")).toContainText("Part A: Remainders");
    // From a reading, and back again with nothing doubled.
    await go(page, "#page=guides"); await page.getByLabel("Or paste it").fill("# Two\n1. One and one?\nAnswer: 2\n2. What color is snow?\n- Light hits it\n- All of it comes back\nAnswer: white"); await expect(found).toContainText("Found 2 questions, 2 with an answer to check, 1 with worked steps");
    await make.click(); await page.getByRole("button", { name: /Show step 1 of 2/ }).click(); await expect(page.locator("#guide-item-Q2")).toContainText("Light hits it"); await saved(page);
    const kept = await page.evaluate(async () => { const { load } = await import("/src/db.ts"); return (await load()).guides.map((g) => [g.title, g.revisions.length]); }); expect(kept).toEqual([["Harbor Math Review", 1], ["Two", 1]]);
    await go(page, "#page=guides"); await page.getByText("No sheet yet? Let an AI write one").click(); await expect(page.locator(".guide-import pre")).toContainText("Answer: 4"); await expect(page.getByLabel("Your study guides").getByRole("button")).toHaveCount(2); await page.screenshot({ path: `${OUT}/guide-list.png`, fullPage: true });
    const bad = await new AxeBuilder({ page }).include("main").analyze(); expect(bad.violations.map((v) => v.id + " " + v.nodes[0].html.slice(0, 200))).toEqual([]); await done();
  },
  async questions() {
    // Questions start from words picked in the reading itself. No internal ID, and no version menu when there is one version.
    const { page, done } = await open(), it = await samples(page); await go(page, "#page=questions"); await page.getByLabel("Source", { exact: true }).selectOption(it.s); await expect(page.getByLabel("Source revision")).toHaveCount(0);
    await page.getByRole("button", { name: "Write questions" }).click(); await expect(page.getByRole("alert")).toContainText("Pick the words your questions are about first");
    await drag(page, ".passage-picker pre", "strangers to meet", false); await expect(page.getByLabel("Exact source passage")).toHaveValue("strangers to meet"); await expect(page.getByRole("alert")).toHaveCount(0); await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `${OUT}/questions-picked.png`, fullPage: true });
    const bad = await new AxeBuilder({ page }).include("main").analyze(); expect(bad.violations.map((v) => v.id + " " + v.nodes[0].html.slice(0, 200))).toEqual([]);
    await page.getByRole("button", { name: "Write questions" }).click(); await expect(page.getByLabel("Exact source passage")).toHaveValue("strangers to meet"); await expect(page.getByRole("button", { name: "Save questions" })).toBeVisible(); await page.screenshot({ path: `${OUT}/questions-draft.png`, fullPage: true });
    await page.getByRole("button", { name: "Leave draft" }).click(); await expect(page.getByText("Manage unfinished drafts (1)")).toBeVisible(); await expect(page.locator("main")).not.toContainText(it.s); await done();
  },
  async marks() {
    // Words on a reading are marked the way a board does it, and the reading opens on a board with what was written.
    const { page, done } = await open(), it = await samples(page); await go(page, "#page=sources&source=" + it.s); await expect(page.locator(".source-reader")).toBeVisible();
    await drag(page, ".source-reader", "strangers to meet"); expect(await page.getByRole("button", { name: "Annotate selected text" }).count()).toBe(0);
    await page.keyboard.type("Is this about planners, or about cities?"); expect(await marked(page, "picked-words")).toEqual(["strangers to meet"]); await page.screenshot({ path: `${OUT}/marks-note.png` }); await page.keyboard.press("Enter"); await expect(box(page)).toHaveCount(0);
    await expect(page.locator("#source-context-notes")).toContainText("Is this about planners, or about cities?"); await expect(page.locator(".reading-mark > button")).toHaveText("strangers to meet");
    // “square” is there three times. The one that was picked is the one that is marked.
    const nth = await page.evaluate(() => { const p = [...document.querySelectorAll(".source-reader p")].find((p) => p.textContent.includes("quiet square")); const n = document.createTreeWalker(p, 4).nextNode(), i = n.data.indexOf("square"), r = document.createRange(), s = getSelection(); r.setStart(n, i); r.setEnd(n, i + 6); s.removeAllRanges(); s.addRange(r); return p.textContent; });
    await expect(box(page)).toBeVisible(); await box(page).getByRole("button", { name: "Highlight" }).click(); await expect.poll(() => marked(page, "own-notes")).toEqual(["square"]);
    expect(await page.evaluate(() => [...CSS.highlights.get("own-notes")][0].startContainer.parentElement.closest("p").textContent)).toBe(nth);
    await expect(page.locator(".tree-item", { hasText: "square" })).toHaveCount(0); await expect(page.locator(".tree-item", { hasText: "strangers to meet" })).toHaveCount(1); await expect(page.locator('.tree-item[aria-current="page"]')).toHaveCount(1);
    await drag(page, ".source-reader", "daily life and jobs"); await box(page).getByRole("button", { name: "Hide it" }).click(); await expect(page.getByText("1 hidden phrase")).toBeVisible();
    let w = await library(page); expect(w.hidden[0].prompt).toContain("Shops bring ____."); expect(w.hidden[0].source.excerpt).toBe("Shops bring daily life and jobs."); expect(w.notes.length).toBe(2);
    // Escape gives up without a trace, and words already typed survive a click elsewhere.
    await drag(page, ".source-reader", "civic life"); await page.keyboard.type("half a thou"); await page.mouse.click(600, 95); await expect(box(page).locator("textarea")).toHaveValue("half a thou"); await box(page).locator("textarea").focus(); await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await expect(box(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Go over" }).click(); await expect(page.locator("main")).toContainText("Shops bring"); await page.goBack(); await expect(here(page)).toContainText(it.title);
    await page.getByRole("button", { name: "Open on a board" }).click(); await expect(page.locator(".react-flow__node")).toHaveCount(2); await expect.poll(() => marked(page, "bd-you")).toEqual(["strangers to meet"]); await page.screenshot({ path: `${OUT}/marks-board.png` });
    // Asking again goes to the same board and adds nothing.
    await tabs(page).nth(1).click(); await page.locator(".reader-more > summary", { hasText: "Open on a board" }).click(); await page.screenshot({ path: `${OUT}/marks-boards.png` }); await page.locator(".reader-boards button", { hasText: "It's on this one" }).click(); await expect(page.locator(".react-flow__node")).toHaveCount(2);
    w = await library(page); expect(w.boards.filter((b) => !b.gone).length).toBe(1);
    await page.reload(); await saved(page); await tabs(page).nth(1).click(); await expect.poll(() => marked(page, "own-notes")).toEqual(["square"]); await page.getByRole("button", { name: "Remove", exact: true }).click(); await expect.poll(() => marked(page, "own-notes")).toEqual([]);
    const found = await new AxeBuilder({ page }).include("main").analyze(); expect(found.violations.map((v) => v.id + " " + v.nodes[0].html.slice(0, 200))).toEqual([]);
    await done();
  },
  async marksPdf() {
    const { columns } = await madePdfs(), { page, done } = await open(), layer = '.page[data-page-number="1"] .textLayer';
    await go(page, "#page=sources"); await page.getByRole("button", { name: "Add source", exact: true }).click(); await page.locator(".modal input[type=file]").first().setInputFiles({ name: "Ledgers.pdf", mimeType: "application/pdf", buffer: Buffer.from(columns) }); await page.getByRole("button", { name: "Preserve document source" }).click();
    await page.getByRole("button", { name: "Original page", exact: true }).click(); await expect(page.locator(layer)).toContainText("The harbor board");
    await drag(page, layer, "nobody asked why the totals disagreed"); await page.keyboard.type("Somebody did."); await page.screenshot({ path: `${OUT}/marks-page.png` }); await page.keyboard.press("Enter"); await expect.poll(() => marked(page, "own-notes")).toEqual(["nobody asked why the totals disagreed"]);
    await drag(page, layer, "the empty shed"); await box(page).getByRole("button", { name: "Hide it" }).click();
    let w = await library(page); expect(w.notes[0].sourcePage).toBe(1); expect(w.hidden[0].source.page).toBe(1); expect(w.hidden[0].source.excerpt).toMatch(/^The clerk who .*had seen the empty shed\.$/); await page.screenshot({ path: `${OUT}/marks-page-kept.png` });
    // The same note is on the text, and on a board it sits on the printed page.
    await page.getByRole("button", { name: "Reading text", exact: true }).click(); await expect(page.locator(".reading-mark > button")).toHaveText("nobody asked why the totals disagreed");
    await page.getByRole("button", { name: "Open on a board" }).click(); await expect(page.locator("[data-card-pages]")).toBeVisible(); await expect.poll(() => marked(page, "bd-you")).toEqual(["nobody asked why the totals disagreed"]); await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/marks-page-board.png` }); await done();
  },
  async marksPhone() {
    const { page, done } = await open(390, 844), it = await samples(page); await go(page, "#page=sources&source=" + it.s); await expect(page.locator(".source-reader")).toBeVisible();
    await drag(page, ".source-reader", "strangers"); const at = await box(page).boundingBox(); expect(at.x).toBeGreaterThanOrEqual(0); expect(at.x + at.width).toBeLessThanOrEqual(390); await page.screenshot({ path: `${OUT}/marks-phone.png` });
    await box(page).locator("textarea").fill("Who counts?"); await box(page).getByRole("button", { name: /Keep note/ }).click(); expect((await library(page)).notes[0].body).toContain("Who counts?");
    // With the Chinese reading aid on, every word is a button with a card of its own, and the words are still words.
    const cn = (await library(page)).sources.find((s) => s.title === "Everyday Chinese"); await go(page, "#page=sources&source=" + cn.id); await expect(here(page)).toContainText("Everyday Chinese"); const aid = page.getByRole("button", { name: "Chinese reading aid" }); if (await aid.count()) await aid.click(); await page.waitForTimeout(600);
    const words = await page.evaluate(() => { const [a, b] = document.querySelectorAll(".source-reader .chinese-word"), r = document.createRange(), s = getSelection(); r.setStart(a.firstChild, 0); r.setEnd(b.firstChild, b.firstChild.length); s.removeAllRanges(); s.addRange(r); return r.toString().replace(/\s/g, ""); });
    await box(page).getByRole("button", { name: "Highlight" }).click(); await expect.poll(async () => (await library(page)).notes.at(-1).excerpt.replace(/\s/g, "")).toBe(words); await expect.poll(async () => (await marked(page, "own-notes")).length).toBe(1); await done();
  },
  async locked() {
    // During a test nothing else opens, and the tabs come back when it ends.
    const { page, done } = await open(); await go(page, "#page=set&set=" + (await samples(page)).set); await page.locator(".mode-grid button").filter({ hasText: "Test" }).click(); await page.getByRole("button", { name: /^Start test/ }).click();
    await expect(page.getByRole("button", { name: "Leave test" })).toBeVisible(); await expect(tabs(page).first()).toBeDisabled(); await rail(page, "Today"); await expect(page.getByRole("button", { name: "Leave test" })).toBeVisible();
    await page.getByRole("button", { name: "Leave test" }).click();
    // The dialog is over everything, with nothing of it covered.
    expect(await page.getByRole("dialog").evaluate((d) => [...d.querySelectorAll("h2, button")].every((x) => { const r = x.getBoundingClientRect(); return x.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }))).toBe(true); await page.screenshot({ path: `${OUT}/locked.png` }); await page.getByRole("dialog").getByRole("button", { name: "Leave test" }).click(); await expect(tabs(page).first()).toBeEnabled(); await rail(page, "Today"); await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
    await done();
  },
};
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(parts);
const results = await Promise.allSettled(wanted.map((name) => parts[name]()));
results.forEach((r, i) => console.log(`${r.status === "fulfilled" ? "PASS" : "FAIL"} ${wanted[i]}${r.status === "rejected" ? "\n" + String(r.reason?.message ?? r.reason).slice(0, 2400) + "\n" + (String(r.reason?.stack).match(/frame-proof\.mjs:\d+:\d+/g) ?? []).join(" ") : ""}`));
await browser.close(); server.kill();
process.exit(results.some((r) => r.status === "rejected") ? 1 : 0);
