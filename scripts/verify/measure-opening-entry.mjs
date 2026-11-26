import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";

const outDir = resolve(process.argv[2]);
assert.ok(outDir.startsWith(resolve("work") + sep), "Use an isolated outDir under work");
await mkdir(outDir, { recursive: true });

let report;
await build({
  build: { outDir, emptyOutDir: true },
  logLevel: "error",
  plugins: [{
    name: "measure-opening-entry",
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(output => output.type === "chunk");
      const entry = chunks.find(chunk => chunk.isEntry);
      const topModules = Object.entries(entry.modules)
        .map(([id, module]) => ({ id, bytes: module.renderedLength }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 30);
      report = { entry: entry.fileName, imports: entry.imports, topModules,
        chunks: chunks.map(chunk => ({ file: chunk.fileName })) };
    },
  }],
});

// Measure the actual emitted files, including Vite's final import rewriting.
const entry = await readFile(resolve(outDir, report.entry));
report.bytes = entry.length;
report.gzip = gzipSync(entry).length;
await Promise.all(report.chunks.map(async chunk => {
  chunk.bytes = (await readFile(resolve(outDir, chunk.file))).length;
}));
const json = JSON.stringify(report, null, 2);
await writeFile(resolve(outDir, "entry-report.json"), json);
console.log(json);
