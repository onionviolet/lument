import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const commands = new Set(["open", "link", "request", "request-background"]);

// Pure routing is exported for platform checks without opening a learner profile.
export function lumenLaunchPlan(command, input, options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const paths = platform === "win32" ? path.win32 : path.posix;
  const root = options.repo ?? repo;
  const stat = options.stat ?? statSync;
  if (!commands.has(command) || typeof input !== "string" || !input.trim())
    throw new Error("Usage: lumen open FILE | link FOLDER | request FILE.lumen-request.json | request-background FILE.lumen-request.json");
  const target = paths.resolve(input);
  let metadata;
  try { metadata = stat(target); }
  catch (error) { throw new Error(`The ${command === "link" ? "folder" : "file"} is unavailable: ${target}`, { cause: error }); }
  if (command === "link" ? !metadata.isDirectory() : !metadata.isFile())
    throw new Error(`Choose a ${command === "link" ? "folder" : "file"}: ${target}`);
  if (command.startsWith("request") && !target.endsWith(".lumen-request.json"))
    throw new Error("Request files must end in .lumen-request.json.");
  const absoluteOverride = (name) => {
    const value = env[name];
    if (!value) return undefined;
    if (!paths.isAbsolute(value)) throw new Error(`${name} must be an absolute path.`);
    return value;
  };
  const binary = absoluteOverride("LUMEN_LAUNCH_BINARY");
  if (env.LUMEN_PROOF_DIR && !binary)
    throw new Error("Proof launches require an explicit LUMEN_LAUNCH_BINARY; the learner app was not opened.");
  const app = binary ? undefined : absoluteOverride("LUMEN_APP");
  const background = command === "request-background";
  const assertPath = (file, directory = false) => {
    try {
      const info = stat(file);
      if (directory ? info.isDirectory() : info.isFile()) return file;
    } catch { /* Report the selected launch target below, never fall back from an override. */ }
    throw new Error(`Lumen launch target is unavailable: ${file}. Build the desktop app or set an absolute LUMEN_LAUNCH_BINARY.`);
  };
  if (platform === "darwin" && !binary) {
    const installed = paths.join(root, "work/desktop-packages/Lumen-Tauri/Lumen.app");
    const packaged = paths.join(root, "src-tauri/target/release/bundle/macos/Lumen.app");
    let bundlePath = app ?? installed;
    if (!app) {
      try { stat(installed); }
      catch (error) {
        if (error.code !== "ENOENT") throw error;
        bundlePath = packaged;
      }
    }
    const bundle = assertPath(bundlePath, true);
    return { file: "/usr/bin/open", args: ["-n", ...(background ? ["-g"] : []), "-a", bundle, "--args", command, target], waitForExit: true };
  }
  const executable = binary ?? app ?? paths.join(root, "src-tauri/target/release", platform === "win32" ? "lumen-desktop.exe" : "lumen-desktop");
  return { file: assertPath(executable), args: [command, target], waitForExit: false };
}

export async function launchLumen(command, input, { cwd } = {}) {
  const plan = lumenLaunchPlan(command, input);
  await new Promise((resolve, reject) => {
    const child = spawn(plan.file, plan.args, {
      shell: false,
      windowsHide: true,
      detached: !plan.waitForExit,
      cwd,
      stdio: plan.waitForExit ? ["ignore", "ignore", "pipe"] : "ignore",
    });
    child.once("error", (error) => reject(new Error(`Could not launch Lumen: ${error.message}`, { cause: error })));
    if (!plan.waitForExit) {
      // A cold native app must outlive this dispatcher; waiting for exit would
      // block the MCP caller until the learner quits the application.
      child.once("spawn", () => { child.unref(); resolve(); });
      return;
    }
    let stderr = "";
    child.stderr?.on("data", (chunk) => { if (stderr.length < 8192) stderr += chunk.toString().slice(0, 8192 - stderr.length); });
    child.once("close", (code, signal) => code === 0 ? resolve()
      : reject(new Error(`Lumen launch failed (${signal ?? code}): ${stderr.trim() || "the application could not be opened"}`)));
  });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length !== 4) {
    console.error("Usage: lumen-launch.mjs open|link|request|request-background PATH");
    process.exitCode = 2;
  } else {
    launchLumen(process.argv[2], process.argv[3]).catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
