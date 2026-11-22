// Native proof that destructive actions wait for Lumen's own confirmation in the
// desktop WebView, where window.confirm returns a Promise at once.
// Build with: npm run build && npx tauri build --features proof --config src-tauri/tauri.proof.conf.json
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const binary = resolve("src-tauri/target/release/bundle/macos/Lumen Proof.app/Contents/MacOS/lumen-desktop");
const dir = await mkdtemp(resolve("work/confirm-native-"));
process.env.LUMEN_PROOF_DIR = dir;
// A fresh store per run so the demo sets are present.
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
const storedSet = (id) => `(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); });
  const v = await new Promise((ok) => { const r = db.transaction("objects").objectStore("objects").get("set:" + ${JSON.stringify(id)}); r.onsuccess = () => ok(r.result); }); db.close(); return !!v; })()`;
const dialog = (title) => `document.querySelector('[role="dialog"][aria-label=${JSON.stringify(title)}]')`;
const button = (scope, text) => `[...${scope}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(text)})`;

try {
  app = spawn(binary, [], { stdio: ["ignore", "ignore", "inherit"] });
  await expect("the app opens with demo sets", `!!document.querySelector(".app-shell")`);
  const id = await run(`return (await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => { const db = r.result; const q = db.transaction("objects").objectStore("objects").getAllKeys(); q.onsuccess = () => ok(q.result); }; })).find((k) => String(k).startsWith("set:")).slice(4);`);
  assert.ok(id, "a demo set exists");
  await act(`location.hash = "#page=set&set=${id}";`);
  await expect("the set page opens", `!!${button("document", "Delete set")}`);

  await act(`${button("document", "Delete set")}.click();`);
  await expect("Delete set opens Lumen's dialog with Cancel focused", `!!${dialog("Delete set")} && document.activeElement?.textContent === "Cancel"`);
  await delay(800);
  await expect("nothing is deleted while the dialog is open", storedSet(id));
  await act(`${button(dialog("Delete set"), "Cancel")}.click();`);
  await delay(800);
  await expect("Cancel keeps the set", `!${dialog("Delete set")} && ${storedSet(id)}`);

  await act(`${button("document", "Delete set")}.click();`);
  await expect("the dialog opens again", `!!${dialog("Delete set")}`);
  await act(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));`);
  await delay(800);
  await expect("Escape keeps the set", `!${dialog("Delete set")} && ${storedSet(id)}`);

  await act(`${button("document", "Delete set")}.click();`);
  await act(`${button(dialog("Delete set"), "Delete set")}.click();`);
  await expect("confirming deletes the set from storage", `(async () => !(await ${storedSet(id)}))()`);

  // Submit with unanswered questions records evidence, so it must wait too.
  const other = await run(`return (await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => { const q = r.result.transaction("objects").objectStore("objects").getAllKeys(); q.onsuccess = () => ok(q.result); }; })).filter((k) => String(k).startsWith("set:"))[0].slice(4);`);
  await act(`location.hash = "#page=setup&set=${other}&mode=Test";`);
  await expect("Test setup opens", `!!${button("document", "Start test")}`);
  await act(`${button("document", "Start test")}.click();`);
  await expect("the test starts with Submit test", `!!${button("document", "Submit test")}`);
  const sessions = `(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); });
    const all = await new Promise((ok) => { const t = db.transaction("history").objectStore("history"); const v = t.getAll(); v.onsuccess = () => ok(v.result); }); db.close();
    return all.filter((x) => x && x.mode === "Test"); })()`;
  await act(`${button("document", "Submit test")}.click();`);
  await expect("Submit with unanswered questions asks first", `!!${dialog("Submit test")}`);
  await act(`${button(dialog("Submit test"), "Cancel")}.click();`);
  await delay(800);
  await expect(
    "Cancel leaves the test open and unsubmitted",
    `!${dialog("Submit test")} && !!${button("document", "Submit test")} && (async () => (await ${sessions}).every((x) => !x.done))()`,
  );
  await act(`${button("document", "Submit test")}.click();`);
  await act(`${button(dialog("Submit test"), "Submit anyway")}.click();`);
  await expect("Submit anyway records the result", `(async () => (await ${sessions}).some((x) => x.done))() && !${button("document", "Submit test")}`);

  await act(`location.hash = "#page=settings";`);
  await expect("Settings opens", `!!${button("document", "Remove demo content")}`);
  await act(`${button("document", "Remove demo content")}.click();`);
  await expect("Remove demo content waits for the dialog", `!!${dialog("Remove demo content")}`);
  await act(`${button(dialog("Remove demo content"), "Cancel")}.click();`);
  await delay(800);
  await expect("Cancel keeps the demo content", `document.querySelectorAll('[role="dialog"]').length === 0 && !!${button("document", "Remove demo content")}`);

  await writeFile(join(dir, "verification.json"), JSON.stringify({ checks }, null, 2) + "\n");
  console.log("Receipt:", join(dir, "verification.json"));
} finally {
  if (app?.exitCode === null) app.kill();
}
