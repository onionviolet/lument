// Run after npm run build. Card retention on Progress, from a synthetic backup built
// with the current model (spaced card answers across days) and restored through the UI.
// Dedicated port 5222 (never 5173 or 5192), in-memory Chrome context. Output: work/retention-proof-*.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_RETENTION_PORT || 5222);
assert.ok(port !== 5173 && port !== 5192, "Use an isolated preview port.");
const origin = `http://127.0.0.1:${port}`;
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/retention-proof-"));
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

async function fixture(now) {
  const bundled = await build({ stdin: { sourcefile: "retention-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank, newSet, newCard, defaults } from './src/model';
    import { createSession } from './src/engine';
    import { exportBackup } from './src/backup';
    const NOW=${now}, DAY=86400000;
    const w=blank();
    const set={...newSet('SYNTHETIC retention set'),cards:['alpha','beta','gamma'].map((t,i)=>({...newCard(),id:'rc'+i,term:'SYNTHETIC '+t,definition:t}))};
    w.sets=[set];
    const s=createSession(w,[set.id],'Write',{...defaults},NOW-40*DAY);
    const at=(card,daysAgo,correct)=>({id:'ra'+card+daysAgo,cardId:'rc'+card,revision:set.cards[card].revision,prompt:'p',expected:'e',response:'r',correct,kind:'typed',time:NOW-daysAgo*DAY,latency:1000});
    // alpha: 40 days, then 10 days (mature, right). beta: 3 days, then 1 day (young, missed). gamma: 2 days, then 1 day (young, right).
    s.attempts=[at(0,40,true),at(0,10,true),at(1,3,true),at(1,1,false),at(2,2,true),at(2,1,true)];
    s.done=true; s.ended=NOW-DAY;
    w.sessions=[s];
    export default (await exportBackup(w,async()=>undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const now = Date.now();
  const backup = join(output, "synthetic-retention.lumen.zip");
  await writeFile(backup, new Uint8Array(await (await fixture(now)).arrayBuffer()));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" })).newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = () => expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await page.goto(origin); await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click(); await saved();
  await openSidebarPage(page, "Progress");
  const region = page.getByRole("region", { name: "Card retention", exact: true });
  await expect(region).toBeVisible();
  const row = (name) => region.getByRole("row", { name: new RegExp("^" + name) }).getByRole("cell");
  await expect(row("Last 7 days")).toHaveText(["50% (1 of 2)", "–", "50% (1 of 2)"]);
  await expect(row("Last 30 days")).toHaveText(["50% (1 of 2)", "100% (1 of 1)", "67% (2 of 3)"]);
  await expect(row("All time")).toHaveText(["50% (1 of 2)", "100% (1 of 1)", "67% (2 of 3)"]);
  pass("Progress shows young and mature retention per period; first answers are left out");
  await region.screenshot({ path: join(output, "retention.png") });
  assert.deepEqual(errors, []);
  console.log(`Retention proof passed ${checks.length} check(s). Output: ${output}`);
} catch (e) {
  console.error(e); errors.push(String(e)); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
