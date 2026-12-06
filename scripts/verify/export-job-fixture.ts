// Synthetic large backup for the export-job measurement and proof: the EMT proof bank
// multiplied K times plus MEDIA distinct generated images attached to question stems.
// Needs work/emt-proof/emt-synthetic.lumen.zip (npm run proof makes it). Run via esbuild:
// npx esbuild scripts/verify/export-job-fixture.ts --bundle --platform=node --format=esm --outfile=work/export-job-fixture.mjs && node work/export-job-fixture.mjs 100 300 40000
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { readBackup, exportBackup } from "../../src/backup";
import { REF } from "../../src/media";
const [K, MEDIA, BYTES] = [Number(process.argv[2] || 100), Number(process.argv[3] || 300), Number(process.argv[4] || 40000)];
const r = await readBackup(new Blob([readFileSync("work/emt-proof/emt-synthetic.lumen.zip")]));
const w: any = structuredClone(r.workspace);
const cols0 = w.questionCollections || [];
const cols: any[] = [];
for (let k = 0; k < K; k++) {
  const sfx = k ? `-x${k}` : "";
  for (const c of cols0) cols.push({ ...c, id: c.id + sfx, title: c.title + (k ? ` ${k}` : ""), items: c.items.map((q: any) => ({ ...q, id: q.id + sfx })) });
}
const store = new Map<string, Blob>();
let made = 0;
for (const c of cols) for (const q of c.items) {
  if (made >= MEDIA) break;
  const bytes = new Uint8Array(BYTES);
  for (let i = 0; i < BYTES; i++) bytes[i] = (i * 31 + made * 7) & 255;
  new DataView(bytes.buffer).setUint32(0, made);
  const hash = createHash("sha256").update(bytes).digest("hex");
  store.set(hash, new Blob([bytes], { type: "image/png" }));
  q.image = { src: REF + hash, alt: `Synthetic image ${made}` };
  made++;
}
w.questionCollections = cols;
const b = await exportBackup(w, async (hash: string) => { const blob = store.get(hash); return blob && { blob, type: "image/png", size: blob.size }; });
writeFileSync(`work/export-job-large.lumen.zip`, Buffer.from(await b.blob.arrayBuffer()));
console.log("questions", cols.reduce((n, c) => n + c.items.length, 0), "media", made, "missing", b.missing.length, "bytes", b.blob.size);
