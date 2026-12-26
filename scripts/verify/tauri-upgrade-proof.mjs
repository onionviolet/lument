// The real upgrade, in the real Mac web view: a library made and used in the installed version (LUMEN_OLD_APP) opens in the candidate
// (LUMEN_NEW_APP), is studied there, and goes back to the installed version three ways: the same library, a copy of the data folder made
// before the update, and backup files. It runs twice, since the installed version breaks pictures and PDFs that came from a restored .lumen.zip:
// once with healthy media, once with those. LUMEN_OLD_REV is the commit the old app was built from; the library is made with that code.
// Both programs need the same file name: macOS keeps a bare program's data under it. Proof-feature builds, synthetic data, hidden windows.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { A, DAY, NEW, OLD, act, answers, changed, check, close, dump, finds, folder, library, look, newStore, ownBackup, quit, review, root, score, start, study } from "./upgrade-kit.mjs";

const clone = (from, to) => execFileSync("cp", ["-Rcp", from, to]);
// LUMEN_ONLY=first runs just the first-format part.
for (const healthy of process.env.LUMEN_ONLY === "first" ? [] : [true, false]) {
  const label = healthy ? "healthy media: " : "pictures from a restored backup: ", store = newStore(); console.log("==", label, folder(store));
  try {
    await start(OLD, store); for (const file of await library(healthy)) assert.equal(await act(`return await bringIn(${JSON.stringify(file)})`), "restored");
    await act(`await write("heart", "not it"); await openRun(); type(await quizBox(), "pulmonary artery"); await pause(100); (await button("Check answer")).click(); await says("Not correct"); await saved(); await capture("SYNTHETIC made in the old one");
      await go("#page=set&set=ready"); await saved(); return 1`);
    await quit(); await start(OLD, store); const before = await look(), made = await dump(); finds(before); console.log("  in the installed version: the picture", before.picture + ", the PDF", before.pdf, "|", Object.keys(study(made)).length, "study records,", Object.keys(made).filter((k) => k.startsWith("reviews/")).length, "card schedules");
    const oldFile = await ownBackup(); await quit(); clone(folder(store), join(root, "kept-" + healthy));

    await start(NEW, store); let first;
    await check(label + "the candidate opens it and shows everything, and no saved record changed", async () => { finds(first = await look()); console.log("  in the candidate: the picture", first.picture + ", the PDF", first.pdf); assert.deepEqual([first.picture, first.pdf], ["opens", "opens"]); const odd = changed(made, await dump()); console.log("  added beside:", odd.filter((k) => !(k in made))); assert.deepEqual(odd.filter((k) => k in made || !k.startsWith("blobs/good:")), []); });
    await check(label + "saving something else there moves no review date, answer or score", async () => { await act(`await capture("SYNTHETIC made in the candidate"); (await button("Toggle theme")).click(); await saved(); return 1`); assert.deepEqual(changed(study(made), study(await dump())), []); });
    await check(label + "studying one ready card moves only that card, to the date the installed version would give", async () => {
      const was = await dump(); await act(`await write("ready", "answer d1"); return 1`); const is = await dump(), moved = changed(was, is).filter((k) => k.startsWith("reviews/")); assert.equal(moved.length, 1, moved.join()); const a = answers(is, "d1").at(-1); assert.deepEqual(review(is, "d1"), JSON.parse(JSON.stringify(A.schedule(review(was, "d1"), a)))); console.log("  next in", Math.round((review(is, "d1").due - a.time) / DAY), "days");
    });
    await check(label + "the half-done quiz goes on there with its miss, and all of it is still there after Quit", async () => { const was = await dump(), kept = await act(`await openRun(); const miss = await until(() => document.querySelector(".quiz-result"), "the miss"), text = miss.innerText; (await button(/^Next/)).click(); await says("SYNTHETIC second question"); type(await quizBox(), "pulmonary vein"); await pause(100); (await button("Check answer")).click(); await until(() => document.querySelector(".quiz-result"), "the result"); await saved(); await go("#page=home"); await saved(); return text`); assert.ok(kept.includes("pulmonary artery"), kept);
      const left = await dump(), fresh = Object.keys(left).filter((k) => k.startsWith("history/qattempt:") && !(k in was)); assert.equal(fresh.length, 1); assert.equal(JSON.parse(left[fresh[0]]).correct, true); await quit(); await start(NEW, store); assert.deepEqual(changed(left, await dump()), []); finds(await look()); });
    const newFile = await ownBackup(), last = await dump(); await quit();

    await start(OLD, store); let back;
    await check(label + "way back 1: the installed version opens the same library, shows everything and what the candidate added, and studies on", async () => {
      back = await look(); finds(back, { notes: ["SYNTHETIC note on page 6", "SYNTHETIC made in the old one", "SYNTHETIC made in the candidate"] }); console.log("  back in the installed version: the picture", back.picture + ", the PDF", back.pdf); assert.deepEqual(changed(last, await dump()), []); assert.deepEqual([back.picture, back.pdf], [before.picture, before.pdf], "media as it was there before");
      await act(`await write("ready", "answer d1"); await capture("SYNTHETIC back in the old one"); return 1`); const is = await dump(); assert.equal(answers(is, "d1").length, answers(last, "d1").length + 1); assert.deepEqual(changed(last, is).filter((k) => k in last && !(k in is)), [], "nothing lost");
      console.log("  Find unused media there says:", (await act(`await go("#page=settings"); (await button("Find unused media")).click(); await pause(2500); return [...document.querySelectorAll("main *")].filter((x) => !x.children.length && /unused/i.test(x.textContent)).map((x) => x.textContent.trim()).join(" / ")`)).slice(0, 300));
    });
    const after = await dump(); await quit(); await start(NEW, store);
    await check(label + "and the candidate opens that again whole", async () => { const again = await look(); finds(again); assert.deepEqual([again.picture, again.pdf], ["opens", "opens"]); assert.deepEqual(changed(after, await dump()).filter((k) => k in after), []); }); await quit();
    await rename(folder(store), join(root, "used-" + healthy)); clone(join(root, "kept-" + healthy), folder(store)); await start(OLD, store);
    await check(label + "way back 2: the copied data folder, put back, is exactly the library from before the update", async () => { assert.deepEqual(changed(made, await dump()), []); const seen = await look(); finds(seen); assert.deepEqual([seen.picture, seen.pdf], [before.picture, before.pdf]); }); await quit();
    const restore = async (binary, file, whole, name, expected = "restored") => { await start(binary, newStore()); await check(label + name, async () => { const said = await act(`return await bringIn(${JSON.stringify(file)})`); if (expected !== "restored") { assert.notEqual(said, "restored"); console.log("  it says:", said); return; } assert.equal(said, "restored"); const there = await dump(); for (const k of Object.keys(whole)) if (/^(objects|history|reviews)\//.test(k) && !/^objects\/course:/.test(k)) assert.equal(there[k], whole[k], k); }); await close(); };
    if (healthy) { await restore(OLD, oldFile, made, "way back 3: a backup file made before the update restores in the installed version"); await restore(NEW, oldFile, made, "and in the candidate"); }
    else await restore(OLD, oldFile, made, "a backup file made by the installed version with such pictures in it can't be opened there, so it's no way back", "refused");
    await restore(OLD, newFile, last, "a backup file made by the candidate restores in the installed version");
  } catch (e) { score.failed++; console.log("FAIL", label, "setting up |", String(e.stack).slice(0, 900)); } finally { await close(); }
}
// The first storage format: one record holds the whole library, pictures inside. The installed version always tries to move it to the new
// format when it opens, and stays in the old one if that fails. The candidate moves nothing. Both starts are possible, so both are checked.
const same = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
const firstFormat = async () => JSON.parse(await act("return JSON.stringify(await first())")), whole = (await library(true))[0].whole;
const plant = async (store) => { await start(NEW, store); await act(`const d = await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); }), names = ["meta", "objects", "history", "reviews", "blobs"], t = d.transaction(names, "readwrite"); for (const n of names) t.objectStore(n).clear(); await new Promise((ok) => { t.oncomplete = ok; }); d.close();
  await new Promise((ok) => { const r = indexedDB.open("lumen-learning", 1); r.onupgradeneeded = () => r.result.createObjectStore("workspace"); r.onsuccess = () => { r.result.close(); ok(); }; }); await first(async (s, wait) => { await wait(s.put(${JSON.stringify(whole)}, "data")); await wait(s.put(1, "generation")); }); return 1`); await close(true); };
const seen = { notes: ["SYNTHETIC note on page 6"] }, one = "first format: ";
try {
  const store = newStore(); await plant(store); await start(NEW, store);
  await check(one + "the candidate opens it where it is, shows everything and changes nothing", async () => { const got = await look(); finds(got, seen); assert.deepEqual([got.picture, got.pdf], ["opens", "opens"]); const now = await firstFormat(); assert.equal(same(now.data), same(whole)); assert.equal(now.movedTo, undefined); assert.deepEqual(Object.keys(await dump()), []); });
  await check(one + "studying there moves only that card, and all of it is there after Quit", async () => {
    await act(`await write("ready", "answer d1"); await capture("SYNTHETIC made in the candidate"); return 1`); const left = await firstFormat(), row = (d, id) => { const { beforeMiss, ...r } = d.reviews.find((x) => x.cardId === id); return r; }, a = left.data.sessions.flatMap((s) => s.attempts).filter((x) => x.cardId === "d1").sort((x, y) => x.time - y.time).at(-1);
    assert.deepEqual(row(left.data, "d1"), JSON.parse(JSON.stringify(A.schedule(row(whole, "d1"), a)))); assert.equal(same(left.data.reviews.filter((r) => r.cardId !== "d1")), same(whole.reviews.filter((r) => r.cardId !== "d1"))); await quit(); await start(NEW, store); assert.equal(same(await firstFormat()), same(left)); finds(await look(), { notes: [...seen.notes, "SYNTHETIC made in the candidate"] });
  });
  const file = await ownBackup(), left = (await firstFormat()).data; await quit(); await start(OLD, store);
  const holds = (d, w) => { for (const [k, list] of [["reviews/", w.reviews], ["history/session:", w.sessions], ["history/qattempt:", w.questionAttempts], ["history/run:", w.assessmentRuns]]) assert.deepEqual(Object.entries(d).filter(([x]) => x.startsWith(k)).map(([, v]) => v).sort(), list.map(same).sort(), k); };
  await check(one + "way back: the installed version then moves it to the new format whole, with what the candidate added", async () => { const got = await look(); finds(got, { notes: [...seen.notes, "SYNTHETIC made in the candidate"] }); assert.deepEqual([got.picture, got.pdf], ["opens", "opens"]); holds(await dump(), left); assert.equal((await firstFormat()).movedTo, "lumen-learning-v2"); });
  const moved = await dump(); await quit(); await start(NEW, store); await check(one + "and the candidate opens that moved library with nothing changed", async () => { const got = await look(); finds(got, seen); assert.deepEqual([got.picture, got.pdf], ["opens", "opens"]); assert.deepEqual(changed(moved, await dump()), []); }); await quit();
  await start(OLD, newStore()); await check(one + "a backup file the candidate makes from it restores in the installed version", async () => { assert.equal(await act(`return await bringIn(${JSON.stringify(file)})`), "restored"); const d = await dump(); assert.equal(Object.keys(d).filter((k) => k.startsWith("reviews/")).length, left.reviews.length); finds(await look(), { notes: [...seen.notes, "SYNTHETIC made in the candidate"] }); }); await close();
  // The installed version was cut off at the last step of its move, and was used since: two copies that differ.
  await start(OLD, store); await act(`await first(async (s, wait) => { await wait(s.delete("movedTo")); await wait(s.put(1, "generation")); }); await capture("SYNTHETIC after the cut"); return 1`); const both = [await dump(), same(await firstFormat())]; await quit();
  await check(one + "a move cut off at its last step: the candidate says there are two copies, opens neither and changes nothing, and the installed version still works", async () => {
    await start(NEW, store, "/Your library is in two copies/.test(document.body.innerText)"); console.log("  it says:", (await act("return document.body.innerText")).replace(/\s+/g, " ").slice(0, 700)); assert.deepEqual(changed(both[0], await dump()), []); assert.equal(same(await firstFormat()), both[1]); await close(); await start(OLD, store); finds(await look(), { notes: ["SYNTHETIC after the cut"] });
  });
} catch (e) { score.failed++; console.log("FAIL", one, "setting up |", String(e.stack).slice(0, 900)); } finally { await close(); }
console.log(`tauri upgrade proof: ${score.passed} passed, ${score.failed} failed`); process.exitCode = score.failed ? 1 : 0;
