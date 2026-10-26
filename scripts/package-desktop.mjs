import { packager } from "@electron/packager";
import { cp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
const stage = path.resolve("work/desktop-stage");
await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });
await cp("dist", path.join(stage, "dist"), { recursive: true });
await cp("desktop", path.join(stage, "desktop"), { recursive: true });
const pkg = JSON.parse(await readFile("package.json", "utf8"));
await writeFile(
  path.join(stage, "package.json"),
  JSON.stringify({
    name: "lumen-desktop",
    productName: "Lumen",
    version: pkg.version,
    main: "desktop/main.cjs",
    private: true,
  }),
);
const result = await packager({
  dir: stage,
  out: path.resolve(process.env.LUMEN_PACKAGE_OUT || "work/desktop-packages"),
  name: "Lumen",
  platform: process.platform,
  arch: process.arch,
  electronVersion: pkg.devDependencies.electron,
  overwrite: true,
  appBundleId: "local.lumen.learning",
  icon: path.resolve("desktop/assets/lumen"),
  asar: false,
  osxSign: false,
});
console.log(result.join("\n"));
