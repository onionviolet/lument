// Build an isolated, ad-hoc signed Mac trial. No registration, release or upload.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

if (process.platform !== "darwin") throw Error("This disk image needs macOS.");
const run = (program, ...args) => execFileSync(program, args, { stdio: "inherit" });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
if (git("status", "--porcelain", "--untracked-files=normal")) throw Error("Commit the intended source before packaging.");
const commit = git("rev-parse", "HEAD");
const { version } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const id = "local.lumen.learning.trial";
const dir = resolve(".local", "packages");
mkdirSync(dir, { recursive: true });
const stage = mkdtempSync(join(dir, "staging-"));
const image = join(dir, "Lumen-" + version + "-" + process.arch + "-" + commit.slice(0, 10) + ".dmg");
if (existsSync(image)) throw Error("The disk image already exists. Keep the tested artifact.");
const config = JSON.stringify({ identifier: id, bundle: { fileAssociations: [] } });
run("npm", "run", "build");
run("npm", "run", "tauri", "--", "build", "--bundles", "app", "--config", config);
run("node", "scripts/sign-local-tauri.mjs");
const app = resolve("src-tauri/target/release/bundle/macos/Lumen.app");
const plist = join(app, "Contents/Info.plist");
const value = key => execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print :" + key, plist], { encoding: "utf8" }).trim();
if (value("CFBundleIdentifier") !== id || value("CFBundleShortVersionString") !== version ||
    value("CFBundleExecutable") !== "lumen-desktop") throw Error("Unexpected bundle identity or version.");
run("ditto", app, join(stage, "Lumen.app"));
writeFileSync(join(stage, "Start here.txt"), [
  "Lumen offline trial " + version, "On a clean Mac, drag Lumen to Applications and open it.",
  "If you already use Lumen, keep this copy in a separate folder. Do not replace your app.",
  "This trial has its own library. It is signed locally and has not been notarized.",
  "Open Library, Sources & notes, then Try a short offline lesson. Save the study file.",
  "For your own Markdown, choose Browse a study folder. Select a word for Mandarin review.",
  "Make a complete backup in Settings & backup before updating. Restore into a fresh library."
].join("\n") + "\n");
// Include the drop target in the image only. Never leave it for local file walkers.
const shortcut = join(stage, "Applications");
symlinkSync("/Applications", shortcut);
try {
  run("hdiutil", "create", "-quiet", "-format", "UDZO", "-volname", "Lumen", "-srcfolder", stage, image);
} finally {
  unlinkSync(shortcut);
}
const sha256 = createHash("sha256").update(readFileSync(image)).digest("hex");
const receipt = { version, commit, sha256, architecture: process.arch, bundleIdentifier: id,
  runtime: "Tauri", channel: "local trial", signing: "ad hoc", notarized: false, cleanInstall: "pending", acceptance: "pending" };
writeFileSync(image + ".json", JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
console.log(image, sha256);
