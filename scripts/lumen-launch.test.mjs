import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import { launchLumen, lumenLaunchPlan } from "./lumen-launch.mjs";

const stat = (file) => ({ isFile: () => !file.endsWith(".app") && !file.endsWith("lessons"),
  isDirectory: () => file.endsWith(".app") || file.endsWith("lessons") });
const unix = (platform = "darwin", env = {}) => ({ platform, env, repo: "/repo", stat });

test("macOS background dispatch adds -g, foreground keeps the existing app route", () => {
  const file = "/tmp/job with spaces.lumen-request.json";
  const background = lumenLaunchPlan("request-background", file, unix());
  assert.deepEqual(background, { file: "/usr/bin/open", args: ["-n", "-g", "-a",
    "/repo/work/desktop-packages/Lumen-Tauri/Lumen.app", "--args", "request-background", file], waitForExit: true });
  const foreground = lumenLaunchPlan("request", file, unix());
  assert.equal(foreground.args.includes("-g"), false);
  assert.equal(lumenLaunchPlan("open", "/tmp/lesson.md", unix()).args.includes("-g"), false);
});

test("Windows and Linux use absolute configured native binaries or the local release fallback", () => {
  const windows = { platform: "win32", env: {}, repo: "C:\\repo", stat };
  const file = "C:\\temp\\job.lumen-request.json";
  assert.deepEqual(lumenLaunchPlan("request-background", file, windows), {
    file: "C:\\repo\\src-tauri\\target\\release\\lumen-desktop.exe", args: ["request-background", file], waitForExit: false });
  assert.equal(lumenLaunchPlan("request", file, { ...windows, env: { LUMEN_APP: "C:\\Apps\\Lumen.exe" } }).file, "C:\\Apps\\Lumen.exe");
  assert.equal(lumenLaunchPlan("request", "/tmp/job.lumen-request.json", unix("linux")).file, "/repo/src-tauri/target/release/lumen-desktop");
});

test("proof binary overrides never silently fall back to the learner application", () => {
  const plan = lumenLaunchPlan("request-background", "/tmp/job.lumen-request.json", unix("darwin", {
    LUMEN_LAUNCH_BINARY: "/proof/lumen", LUMEN_APP: "/learner/Lumen.app", LUMEN_PROOF_DIR: "/proof/profile",
  }));
  assert.equal(plan.file, "/proof/lumen");
  assert.equal(plan.waitForExit, false);
  assert.throws(() => lumenLaunchPlan("request", "/tmp/job.lumen-request.json", unix("darwin", { LUMEN_PROOF_DIR: "/proof/profile" })), /explicit LUMEN_LAUNCH_BINARY/);
  assert.throws(() => lumenLaunchPlan("request", "/tmp/job.lumen-request.json", unix("linux", { LUMEN_LAUNCH_BINARY: "relative" })), /absolute/);
  assert.throws(() => lumenLaunchPlan("request", "/tmp/job.lumen-request.json", { ...unix(),
    env: { LUMEN_APP: "/missing/Lumen.app" }, stat: (file) => { if (file.startsWith("/missing")) throw Error("missing"); return stat(file); } }), /launch target is unavailable/);
});

test("invalid commands, request suffixes and input types fail before launch", () => {
  assert.throws(() => lumenLaunchPlan("delete", "/tmp/file", unix()), /Usage/);
  assert.throws(() => lumenLaunchPlan("request-background", "/tmp/file.json", unix()), /must end/);
  assert.throws(() => lumenLaunchPlan("link", "/tmp/file", unix()), /Choose a folder/);
});

test("native dispatch returns while a synthetic child remains alive and keeps argument bytes", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lumen-launch-"));
  const previous = process.env.LUMEN_LAUNCH_BINARY;
  const input = path.join(root, "synthetic learner text & 字.json");
  let pid;
  try {
    await writeFile(input, "{}", "utf8");
    await writeFile(path.join(root, "open"), `
      const fs = require("node:fs");
      process.chdir(require("node:os").tmpdir());
      fs.writeFileSync(process.argv[2] + ".marker", JSON.stringify({ pid: process.pid, args: process.argv.slice(2) }));
      setTimeout(() => {}, 15000);
    `, "utf8");
    process.env.LUMEN_LAUNCH_BINARY = process.execPath;
    await launchLumen("open", input, { cwd: root });
    let marker;
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      try { marker = JSON.parse(await readFile(input + ".marker", "utf8")); break; }
      catch { await new Promise((resolve) => setTimeout(resolve, 20)); }
    }
    assert.ok(marker, "synthetic launched child wrote its marker");
    pid = marker.pid;
    assert.deepEqual(marker.args, [input]);
    assert.doesNotThrow(() => process.kill(pid, 0), "dispatcher did not wait for the cold child to exit");
    const broken = path.join(root, "not-an-application");
    await writeFile(broken, "synthetic invalid executable", "utf8");
    process.env.LUMEN_LAUNCH_BINARY = broken;
    await assert.rejects(launchLumen("open", input), /Could not launch Lumen/);
  } finally {
    if (pid) { try { process.kill(pid); } catch { /* Fixture has already exited. */ } }
    if (previous === undefined) delete process.env.LUMEN_LAUNCH_BINARY;
    else process.env.LUMEN_LAUNCH_BINARY = previous;
    assert.ok(path.resolve(root).startsWith(path.resolve(tmpdir()) + path.sep + "lumen-launch-"));
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}, 20000);

test("macOS finds the Tauri CLI bundle in a fresh worktree but respects an explicit target", () => {
  const options = { ...unix(), stat(file) {
    if (file.includes("desktop-packages") || file === "/bad.app")
      throw Object.assign(new Error("missing"), { code: "ENOENT" });
    return stat(file);
  }};
  assert.ok(lumenLaunchPlan("open", "/tmp/file.md", options).args.includes("/repo/src-tauri/target/release/bundle/macos/Lumen.app"));
  assert.throws(() => lumenLaunchPlan("open", "/tmp/file.md", { ...options, env: { LUMEN_APP: "/bad.app" } }), /unavailable/);
});
