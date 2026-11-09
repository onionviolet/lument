// Local builds have no Developer ID identity. Seal the final macOS bundle ad hoc,
// including when Cargo reused an executable from a proof/configuration build.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
if (process.platform === "darwin") {
  const app = resolve("src-tauri/target/release/bundle/macos/Lumen.app");
  for (const args of [["--force", "--deep", "--sign", "-", "--timestamp=none", app], ["--verify", "--deep", "--strict", app]]) {
    const result = spawnSync("codesign", args, { stdio: "inherit" });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  console.log("Local Tauri bundle sealed and verified (ad hoc, not notarized).");
}
