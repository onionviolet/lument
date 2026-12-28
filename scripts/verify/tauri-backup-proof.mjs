// Native proof of folder backups in the real WKWebView. Needs the proof-feature binary:
//   npm run build && npx tauri build --features proof --no-bundle --config src-tauri/tauri.proof.conf.json
// Never run this against a learner profile: it uses a synthetic data dir under work/ and
// an isolated WebKit store, and the proof build takes the backup folder from
// LUMEN_PROOF_BACKUP_DIR instead of opening the native folder dialog.
import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve("work/backup-native");
const backups = resolve(root, "backups");
await rm(root, { recursive: true, force: true });
await mkdir(backups, { recursive: true });
process.env.LUMEN_PROOF_DIR = root;
const { run } = await import("./tauri-driver.mjs");

const app = spawn(resolve("src-tauri/target/release/lumen-desktop"), [], {
  env: { ...process.env, LUMEN_PROOF_DIR: root, LUMEN_PROOF_BACKUP_DIR: backups },
  stdio: "ignore",
});
const results = [];
const pass = (name) => {
  results.push(name);
  console.log("PASS", name);
};
try {
  let started = false;
  for (let i = 0; i < 100 && !started; i++) {
    try {
      await readFile(resolve(root, "endpoint"));
      started = true;
    } catch {
      await sleep(200);
    }
  }
  assert.ok(started, "proof app did not start (is it a proof-feature build?)");
  // The page must be loaded before commands can run.
  for (let i = 0; i < 4; i++) {
    try {
      if (await run("return !!window.lumenDesktop?.saveToBackupFolder")) break;
    } catch {}
    await sleep(500);
  }

  assert.equal(await run("return await window.lumenDesktop.backupFolder()"), null);
  pass("No folder is set on a fresh profile");

  assert.equal(await run("return await window.lumenDesktop.chooseBackupFolder()"), backups);
  assert.equal(await run("return await window.lumenDesktop.backupFolder()"), backups);
  pass("Choosing a folder stores it (dialog replaced by an env override in the proof build)");

  const name = await run(
    "return await window.lumenDesktop.saveToBackupFolder('proof-1.lumen.zip', new Blob([new Uint8Array([80,75,1,2,3])]))",
  );
  assert.equal(name, "proof-1.lumen.zip");
  assert.deepEqual([...(await readFile(resolve(backups, name)))], [80, 75, 1, 2, 3]);
  pass("A backup is written into the chosen folder with the exact bytes");

  await assert.rejects(
    run(
      "return await window.lumenDesktop.saveToBackupFolder('proof-1.lumen.zip', new Blob([new Uint8Array([9])]))",
    ),
    /already exists/,
  );
  assert.deepEqual([...(await readFile(resolve(backups, name)))], [80, 75, 1, 2, 3]);
  pass("An existing backup is never overwritten");

  await assert.rejects(
    run(
      "return await window.lumenDesktop.saveToBackupFolder('notes.txt', new Blob([new Uint8Array([1])]))",
    ),
    /named like/,
  );
  const traversal = await run(
    "return await window.lumenDesktop.saveToBackupFolder('../../escape.lumen.zip', new Blob([new Uint8Array([2])]))",
  );
  assert.equal(traversal, "escape.lumen.zip");
  assert.ok((await readdir(backups)).includes("escape.lumen.zip"));
  await assert.rejects(readFile(resolve(root, "..", "escape.lumen.zip")), /ENOENT/);
  pass("Other extensions are refused and path parts are stripped, staying inside the folder");

  assert.ok(!(await readdir(backups)).some((f) => f.includes("lumen-tmp")));
  pass("No temporary files are left behind");

  // Scheduled path: switch on, reload, and the 15 second timer saves a real backup.
  await run(
    "localStorage.removeItem('lumen.lastBackup.v1'); localStorage.setItem('lumen.autoBackup.v1','on'); setTimeout(()=>location.reload(),800); return true",
  );
  let auto;
  for (let i = 0; i < 90 && !auto; i++) {
    await sleep(1000);
    // With the screen locked, macOS puts the page to sleep and its timers stop. Asking it something wakes it.
    await run("return true", 1500).catch(() => {});
    auto = (await readdir(backups)).find((f) => f.startsWith("lumen-auto-"));
  }
  assert.ok(auto, "no automatic backup appeared within 90 seconds");
  const bytes = await readFile(resolve(backups, auto));
  assert.equal(bytes.subarray(0, 2).toString(), "PK");
  assert.ok(bytes.includes(Buffer.from("manifest.json")));
  pass(`Automatic backup was saved by the scheduler (${auto}, ${bytes.length} bytes, zip with manifest)`);

  const before = (await readdir(backups)).length;
  await sleep(3000);
  assert.equal((await readdir(backups)).length, before);
  pass("A second backup is not made within a day");

  await run("await window.lumenDesktop.clearBackupFolder(); return true");
  assert.equal(await run("return await window.lumenDesktop.backupFolder()"), null);
  assert.equal((await readdir(backups)).length, before);
  pass("Forgetting the folder leaves existing backups in place");
} finally {
  app.kill();
}
await writeFile(resolve(root, "result-summary.json"), JSON.stringify({ date: new Date().toISOString(), results }, null, 2));
console.log("ALL PASSED", results.length);
