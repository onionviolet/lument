// Pictures that came from a restored backup, which the installed version stores as a whole backup each: how long the candidate's repair takes,
// what it needs on a nearly full disk, and what is left when Lumen is quit or killed halfway. 60 pictures, about 210 MB in the installed version.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { A, NEW, OLD, act, changed, check, close, folder, newStore, noise, quit, room, root, score, start } from "./upgrade-kit.mjs";

// Node's own copy takes the full space even when asked for a clone, so this is the Mac's.
const clone = (from, to) => execFileSync("cp", ["-Rcp", from, to]), mb = (n) => Math.round(n / 1048576) + " MB", size = (dir) => +execFileSync("du", ["-sk", dir]).toString().split("\t")[0] * 1024;
const blobs = new Map(); let w = { ...A.blank(), sets: [] };
for (let s = 0; s < 5; s++) { const cards = []; for (let j = 0; j < 12; j++) { const { ref, stored } = await A.blobToRef(new Blob([noise()], { type: "image/png" })); blobs.set(ref.slice(11), stored); cards.push({ ...A.newCard(), id: `p${s}-${j}`, term: `SYNTHETIC p${s}-${j}`, definition: `answer p${s}-${j}`, termImage: ref }); } w.sets.push({ id: `pics${s}`, title: `SYNTHETIC pictures ${s}`, description: "", cards, favorite: false, archived: false, updated: Date.now() }); }
for (const s of w.sets) { const x = A.createSession(w, [s.id], "Write", { ...A.defaults, count: 12 }), at = Date.now() - 9 * 86400000; w = A.withSession(w, { ...x, started: at, done: true, index: 12, attempts: x.questions.map((q, i) => ({ ...A.attempt(q, i % 4 ? q.card.definition : "not it", x.options), time: at + i * 9000 })) }); }
const zip = Buffer.from(await (await A.exportBackup(w, async (h) => blobs.get(h))).blob.arrayBuffer()), expected = zip.length * blobs.size;
console.log(`backup ${mb(zip.length)}, ${blobs.size} pictures of ${mb([...blobs.values()].reduce((n, b) => n + b.size, 0))} together; the installed version should need about ${mb(expected)}. Free: ${(await room()).toFixed(1)} GB`); if (expected > 2 ** 30) throw new Error("Too big. Use fewer pictures.");

const prints = () => act("return await dump(true)"), good = (d) => Object.keys(d).filter((k) => k.startsWith("blobs/good:")).length;
const count = `const goods = async () => { const d = await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); }), keys = await new Promise((ok) => { const r = d.transaction("blobs").objectStore("blobs").getAllKeys(); r.onsuccess = () => ok(r.result); }); d.close(); return keys.filter((k) => String(k).startsWith("good:")).length; }, pictures = () => { const all = [...document.querySelectorAll("main img")]; all.forEach((x) => { x.loading = "eager"; }); return all.filter((x) => x.complete && x.naturalWidth === 140).length; };`;
const shown = (set) => act(`${count} location.hash = "#page=home"; await pause(500); const t = performance.now(); location.hash = "#page=set&set=pics${set}"; await until(() => pictures() >= 1, "a picture", 60000); const one = performance.now() - t; await until(() => pictures() >= 12, "all 12 pictures", 60000); const all = performance.now() - t; for (let i = 0; i < 300 && await goods() < 60 && !window.noRepair; i++) await pause(100); return { one, all, stored: performance.now() - t, goods: await goods() }`);
const secs = (n) => (n / 1000).toFixed(1) + " s", rightAfter = (before, now) => assert.deepEqual(changed(before, now).filter((k) => k in before || !k.startsWith("blobs/good:")), []);
try {
  const store = newStore(), kept = join(root, "kept"); let n = 0; const again = async () => { await rename(folder(store), join(root, "used" + ++n)); clone(kept, folder(store)); };
  await start(OLD, store); assert.equal(await act(`return await bringIn(${JSON.stringify({ name: "p.lumen.zip", type: "application/zip", b64: zip.toString("base64") })})`), "restored"); await quit(); await start(OLD, store);
  const broken = await act(`${count} await go("#page=set&set=pics0"); await says("SYNTHETIC p0-0"); await pause(3000); const open = pictures(); await go("#page=settings"); await saved(); return open`), made = await prints(); await quit(); const was = size(folder(store)); console.log(`  installed version: ${broken} of 12 pictures open, data folder ${mb(was)}`); assert.equal(broken, 0, "the pictures are broken there"); clone(folder(store), kept);
  await check("the candidate opens without repairing, then the first look at a picture repairs all 60", async () => {
    const t = performance.now(); await start(NEW, store, "document.querySelector('#workspace-sidebar')", 0); console.log("  opens in", secs(performance.now() - t)); await sleep(5000); console.log("  repaired after 5 s on Settings, with no picture in sight:", good(await prints())); assert.equal(good(await prints()), 0); const got = await shown(0); console.log(`  first picture after ${secs(got.one)}, all 12 of the set after ${secs(got.all)}, all ${got.goods} repaired and stored after ${secs(got.stored)}`); assert.equal(got.goods, 60);
    rightAfter(made, await prints()); const later = await shown(3); console.log(`  another set later: first picture after ${secs(later.one)}`); await quit(); console.log(`  data folder ${mb(size(folder(store)))}, before ${mb(was)}`);
  });
  await again(); await check("on a nearly full disk it stores nothing, still shows the pictures and says so, and repairs once there is room", async () => {
    await start(NEW, store); const real = await act("return await window.lumenDesktop.freeSpace()"); console.log(`  Lumen reads ${(real / 2 ** 30).toFixed(1)} GB free, the Mac says ${(await room()).toFixed(1)}`); assert.ok(Math.abs(real / 2 ** 30 - await room()) < 1);
    const got = await act(`${count} const real = window.lumenDesktop.freeSpace; window.lumenDesktop.freeSpace = async () => 503 * 1048576; if (await window.lumenDesktop.freeSpace() !== 503 * 1048576) throw new Error("couldn't pretend"); await go("#page=set&set=pics0"); await until(() => pictures() >= 12, "all 12 pictures", 60000); const said = (await until(() => document.body.innerText.match(/A picture from an old backup shows[^\\n]*/), "the notice"))[0]; await pause(1500); const none = await goods(); window.lumenDesktop.freeSpace = real; return { said, none }`); console.log("  pretending 503 MB free, it says:", got.said); assert.equal(got.none, 0); rightAfter(made, await prints());
    await sleep(61000); const later = await shown(1); console.log("  with room again, a minute later:", later.goods, "repaired"); assert.equal(later.goods, 60); await quit();
  });
  // Each checksum waits a little, so there is a middle to stop in.
  const slowly = `const real = crypto.subtle.digest.bind(crypto.subtle); crypto.subtle.digest = async (...a) => { await pause(60); return real(...a); }; location.hash = "#page=set&set=pics0"; for (let i = 0; i < 2000 && await goods() < 25; i++) await pause(30);`;
  for (const [how, stop] of [["killed", async () => { await act(`${count} ${slowly} return 1`); await close(true); }], ["quit", async () => { const t = performance.now(); await act(`${count} ${slowly} return 1`); const at = performance.now(); await quit(); console.log("  Quit took", secs(performance.now() - at - 1500), "in the middle of it"); }]]) {
    await again(); await check(`${how} halfway: nothing saved is touched, the installed version still opens it, and the rest is repaired next time`, async () => {
      await start(NEW, store); await stop(); await start(OLD, store); const half = await prints(); console.log(`  ${how} with ${good(half)} of 60 repaired`); assert.ok(good(half) >= 25 && good(half) < 60); rightAfter(made, half); assert.match(await act(`await go("#page=set&set=pics0"); await says("SYNTHETIC p0-11"); return document.querySelector("main").innerText`), /SYNTHETIC p0-0/); await quit();
      await start(NEW, store); const all = []; for (let s = 0; s < 5; s++) all.push(await shown(s)); console.log(`  next time: ${all.at(-1).goods} repaired, slowest set ${secs(Math.max(...all.map((x) => x.all)))}`); assert.equal(all.at(-1).goods, 60); rightAfter(made, await prints()); await quit();
    });
  }
} catch (e) { score.failed++; console.log("FAIL setting up |", String(e.stack).slice(0, 900)); } finally { await close(); console.log("free", (await room()).toFixed(1), "GB"); }
console.log(`tauri repair proof: ${score.passed} passed, ${score.failed} failed`); process.exitCode = score.failed ? 1 : 0;
