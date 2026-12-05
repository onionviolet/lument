// Synthetic scale fixture: multiplies the EMT proof bank K times (default 20).
// Needs work/emt-proof/emt-synthetic.lumen.zip (npm run proof makes it). Run:
// npx esbuild scripts/verify/scale-fixture.ts --bundle --platform=node --format=esm --outfile=work/scale.mjs && node work/scale.mjs 100
import { readFileSync, writeFileSync } from "node:fs";
import { readBackup, exportBackup } from "../../src/backup";
const K = Number(process.argv[2] || 20);
const r = await readBackup(new Blob([readFileSync("work/emt-proof/emt-synthetic.lumen.zip")]));
const w: any = structuredClone(r.workspace);
const sets0 = w.sets, cols0 = w.questionCollections || [], att0 = w.questionAttempts || [];
const sets: any[] = [], cols: any[] = [], att: any[] = [];
for (let k = 0; k < K; k++) {
  const sfx = k ? `-x${k}` : "";
  for (const s of sets0) sets.push({ ...s, id: s.id + sfx, title: s.title + (k ? ` ${k}` : ""), cards: s.cards.map((c: any) => ({ ...c, id: c.id + sfx })) });
  for (const c of cols0) cols.push({ ...c, id: c.id + sfx, title: c.title + (k ? ` ${k}` : ""), items: c.items.map((q: any) => ({ ...q, id: q.id + sfx })) });
  for (const a of att0) att.push({ ...a, id: (a.id || "") + sfx, itemId: a.itemId ? a.itemId + sfx : a.itemId });
}
Object.assign(w, { sets, questionCollections: cols, questionAttempts: att });
const b = await exportBackup(w, async () => undefined);
writeFileSync(`work/emt-x${K}.lumen.zip`, Buffer.from(await b.blob.arrayBuffer()));
console.log("sets", sets.length, "cards", sets.reduce((n, s) => n + s.cards.length, 0), "questions", cols.reduce((n, c) => n + c.items.length, 0), "attempts", att.length, "bytes", b.blob.size);
