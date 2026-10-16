// Bundles large-workspace.ts with the repo's esbuild and writes a v1 backup JSON.
import { build } from "esbuild";
import { writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Optional second argument "media:S|M|L" builds the media-heavy A2 tiers.
const out = process.argv[2] || "work/large-workspace-backup.json";
const tier = (process.argv[3] || "").replace("media:", "");
const tiers = {
  S: { pdfs: 5, images: 50 },
  M: { pdfs: 15, images: 200 },
  L: { pdfs: 30, images: 400 },
};
const dir = await mkdtemp(join(tmpdir(), "lumen-fixture-"));
const bundle = join(dir, "large-workspace.mjs");
await build({
  entryPoints: [new URL("./large-workspace.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: bundle,
  logLevel: "warning",
});
const { largeBackup, mediaBackup } = await import(bundle);
const data = tier ? mediaBackup(tiers[tier]) : largeBackup();
const w = data.workspace;
await writeFile(out, JSON.stringify(data));
console.log(
  JSON.stringify({
    out,
    cards: w.sets.reduce((n, s) => n + s.cards.length, 0),
    attempts: w.sessions.reduce((n, s) => n + s.attempts.length, 0),
    reviews: w.reviews.length,
    questionItems: w.questionCollections.reduce(
      (n, c) => n + c.items.length,
      0,
    ),
    questionAttempts: (w.questionAttempts || []).length,
    sources: w.sources.length,
    bytes: JSON.stringify(data).length,
  }),
);
