import { readFile, writeFile, rename } from "node:fs/promises";
import { basename } from "node:path";
// Only connects to builds compiled with the proof feature and a synthetic profile.
// macOS keeps a bare program's data under its file name, so two programs with different names never see the same library.
const names = [process.env.LUMEN_NEW_APP, process.env.LUMEN_OLD_APP].filter(Boolean).map((app) => basename(app));
if (new Set(names).size > 1) throw new Error(`Give both test programs the same file name (${names.join(", ")}), or each opens its own library.`);
const dir = process.env.LUMEN_PROOF_DIR || "work/drag-tauri/native-proof";
export async function run(script, timeoutMs = 20000) {
  const id = String(Date.now()) + "-" + String(Math.random());
  await writeFile(dir + "/command.tmp", JSON.stringify({ id, script }));
  await rename(dir + "/command.tmp", dir + "/command.json");
  for (let i = 0; i < Math.ceil(timeoutMs / 50); i++) {
    try {
      const r = JSON.parse(await readFile(dir + "/result.json", "utf8"));
      if (r.id === id) {
        if (r.error) throw Error(r.error + "\n" + r.stack);
        return r.value;
      }
    } catch (e) {
      if (!["ENOENT"].includes(e.code) && !(e instanceof SyntaxError)) throw e;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error("Native evaluation timeout");
}
if (process.argv[1]?.endsWith("tauri-driver.mjs") && process.argv[2])
  console.log(JSON.stringify(await run(process.argv[2]), null, 2));
