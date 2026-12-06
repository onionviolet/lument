// SP1 measurement: Today and Progress on the card-heavy fixtures, measured in-page with
// requestAnimationFrame and PerformanceObserver("longtask"), plus an optional CDP CPU profile.
// Serve a production build first (never port 5173), then:
//   LUMEN_URL=http://127.0.0.1:5251/ node scripts/verify/cards-speed.mjs <backup.lumen.zip> [--profile]
// Timing mode prints one JSON line per run. --profile prints the top self-time functions per page
// (serve a build made with `vite build --sourcemap` so names resolve). Synthetic data only.
import { chromium } from "playwright";
import { SourceMapConsumer } from "source-map-js";

const file = process.argv[2];
const profile = process.argv.includes("--profile");
const base = process.env.LUMEN_URL || "http://127.0.0.1:5251/";
const RUNS = 3;
const b = await chromium.launch({ headless: true, channel: "chrome" });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
const p = await ctx.newPage();
await p.goto(base);
await p.locator("main h1, main h2").first().waitFor();
await p.getByRole("button", { name: /Settings & backup/ }).first().click();
await p.locator("input[type=file]").setInputFiles(file);
const also = p.getByRole("checkbox", { name: /Also use this backup/ });
if (await also.count()) await also.check();
const t0 = Date.now();
await p.getByRole("button", { name: "Restore validated backup", exact: true }).click();
await p.getByText(/Backup imported/).first().waitFor({ timeout: 600000 });
console.error("restore ms", Date.now() - t0);
await p.waitForTimeout(3000);

// Sampler: every animation frame record [ms, h1 text, today planner shown, progress fully shown].
await ctx.addInitScript(() => {
  window.__long = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true });
  window.__s = [];
  window.__sample = (ms) => {
    const end = performance.now() + ms;
    window.__s = [];
    const tick = () => {
      const h = document.querySelector("main h1");
      const progressDone = [...document.querySelectorAll("main h2")].some((x) => x.textContent === "Saved card sessions" || x.textContent === "Your first session starts here");
      window.__s.push([Math.round(performance.now() * 10) / 10, h ? h.textContent : "", !!document.querySelector("#today-plans"), progressDone]);
      if (performance.now() < end) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  window.__sample(4000);
});

await p.reload(); await p.waitForTimeout(4500);

const summarise = async (from, hitKey) => {
  const { s, long } = await p.evaluate(() => ({ s: window.__s, long: window.__long }));
  const hit = s.find((x) => hitKey(x));
  const at = hit ? hit[0] : -1;
  const tasks = long.filter(([st]) => st >= from && (at < 0 || st < at));
  const all = long.filter(([st]) => st >= from);
  return {
    ms: at < 0 ? -1 : Math.round(at - from),
    longBefore: tasks.length, longBeforeMs: Math.round(tasks.reduce((n, [, d]) => n + d, 0)), longMax: Math.round(Math.max(0, ...all.map((x) => x[1]))),
    longAll: all.length, longAllMs: Math.round(all.reduce((n, [, d]) => n + d, 0)),
  };
};
const hasHeading = (x) => x[1] && x[1] !== "Loading…";

async function viaNav(label) { // in-page navigation, from the sidebar
  await p.evaluate(() => { window.__long.length = 0; });
  await p.evaluate(() => window.__sample(3000));
  const from = await p.evaluate((l) => { const t = performance.now(); [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === l).click(); return t; }, label);
  await p.waitForTimeout(3300);
  return summarise(from, (x) => x[1] === label && (label !== "Progress" || x[3]));
}
async function launch(label) { // reload with this page as the landing page
  await p.getByRole("button", { name: new RegExp(`^${label}$`) }).first().click();
  await p.waitForTimeout(800);
  await p.reload();
  await p.waitForTimeout(5500);
  return summarise(0, (x) => hasHeading(x) && (label !== "Progress" || x[3]));
}

if (!profile) {
  const out = { Today: [], TodayPlanner: [], ProgressOpen: [], ProgressLaunch: [] };
  for (let i = 0; i < RUNS; i++) {
    await p.getByRole("button", { name: /^Today$/ }).first().click(); await p.waitForTimeout(500);
    const nav = await viaNav("Progress");
    await p.getByRole("button", { name: /^Today$/ }).first().click(); await p.waitForTimeout(500);
    const t = await launch("Today");
    const planner = await summarise(0, (x) => x[2]);
    const pl = await launch("Progress");
    out.Today.push(t); out.TodayPlanner.push(planner); out.ProgressOpen.push(nav); out.ProgressLaunch.push(pl);
  }
  console.log(JSON.stringify(out));
} else {
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  const maps = new Map();
  async function mapFor(url) {
    if (!maps.has(url)) {
      try { const r = await fetch(url + ".map"); maps.set(url, r.ok ? new SourceMapConsumer(await r.json()) : null); } catch { maps.set(url, null); }
    }
    return maps.get(url);
  }
  async function top(prof, n = 8) {
    const self = new Map(); const byId = new Map(prof.nodes.map((x) => [x.id, x]));
    prof.samples.forEach((id, i) => { self.set(id, (self.get(id) || 0) + (prof.timeDeltas[i] || 0)); });
    const agg = new Map();
    for (const [id, us] of self) {
      const cf = byId.get(id).callFrame; let name = cf.functionName || "(anonymous)"; let where = cf.url.replace(base, "") + ":" + (cf.lineNumber + 1);
      const m = cf.url && cf.lineNumber >= 0 && (await mapFor(cf.url));
      if (m) { const o = m.originalPositionFor({ line: cf.lineNumber + 1, column: cf.columnNumber }); if (o.source) { where = o.source.replace(/^.*\/(src|node_modules)\//, "$1/") + ":" + o.line; name = o.name || name; } }
      const k = name + " @ " + where; agg.set(k, (agg.get(k) || 0) + us);
    }
    const total = [...agg].filter(([k]) => !k.startsWith("(idle)")).reduce((a, [, v]) => a + v, 0);
    return { activeMs: Math.round(total / 1000), top: [...agg].filter(([k]) => !k.startsWith("(idle)") && !k.startsWith("(program)")).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / 1000).toFixed(1)} ms  ${k}`) };
  }
  const res = {};
  const domClick = (l) => p.evaluate((l) => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === l).click(), l);
  // Progress opened from Today inside the app.
  await p.getByRole("button", { name: /^Today$/ }).first().click(); await p.waitForTimeout(600);
  await cdp.send("Profiler.start");
  await domClick("Progress"); await p.waitForTimeout(2500);
  res.ProgressOpen = await top((await cdp.send("Profiler.stop")).profile);
  // Today as a launch page (includes app start and loading the workspace).
  await p.getByRole("button", { name: /^Today$/ }).first().click(); await p.waitForTimeout(600);
  await cdp.send("Profiler.start");
  await p.reload(); await p.waitForTimeout(5000);
  res.TodayLaunch = await top((await cdp.send("Profiler.stop")).profile);
  // Today opened from Progress inside the app (planner and due lists, without app start).
  await p.getByRole("button", { name: /^Progress$/ }).first().click(); await p.waitForTimeout(2500);
  await cdp.send("Profiler.start");
  await domClick("Today"); await p.waitForTimeout(2500);
  res.TodayOpen = await top((await cdp.send("Profiler.stop")).profile);
  console.log(JSON.stringify(res, null, 1));
}
await b.close();
