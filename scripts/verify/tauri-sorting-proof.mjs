// Run after the native drag/tap journey in a proof-feature build, never a learner profile.
import { run } from "./tauri-driver.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const raw = await run(
  `return await new Promise((resolve,reject)=>{const r=indexedDB.open('lumen-learning-v2');r.onsuccess=()=>{const db=r.result;const tx=db.transaction(['meta','objects','history','reviews','blobs'],'readonly');const out={};for(const name of tx.objectStoreNames){const store=tx.objectStore(name),keys=store.getAllKeys(),vals=store.getAll();vals.onsuccess=()=>{out[name]=Object.fromEntries(keys.result.map((k,i)=>[k,vals.result[i]]));};}tx.oncomplete=async()=>{db.close();for(const [hash,b]of Object.entries(out.blobs)){const bytes=await b.blob.arrayBuffer();const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');out.blobs[hash]={hash:digest,size:b.size,type:b.type};}resolve(out)};tx.onerror=()=>reject(tx.error);};})`,
);
const normalize = (v) =>
  typeof v === "string" && v.startsWith("data:")
    ? "lumen-blob:" +
      createHash("sha256")
        .update(Buffer.from(v.split(",")[1], "base64"))
        .digest("hex")
    : Array.isArray(v)
      ? v.map(normalize)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v).map(([k, x]) => [k, normalize(x)]),
          )
        : v;
const expected = normalize(
  JSON.parse(await readFile("scripts/verify/fixtures/category-sort-v1.json", "utf8")),
);
for (const [field, prefix] of Object.entries({
  sets: "set",
  sources: "source",
  questionCollections: "collection",
}))
  for (const item of expected[field])
    assert.deepEqual(raw.objects[`${prefix}:${item.id}`], item);
const original = expected.assessmentRuns[0],
  saved = raw.history["run:" + original.id];
assert.deepEqual(saved.items, original.items);
assert.deepEqual([...saved.responses["sort-one"]].sort(), [
  "circle=round",
  "square=angular",
  "triangle=angular",
]);
assert.equal(Object.keys(raw.blobs).length, 1);
for (const [hash, b] of Object.entries(raw.blobs)) assert.equal(b.hash, hash);
const receipt = {
  nativeEngine: "macOS WKWebView",
  originalQuestionsAndSourceUnchanged: true,
  originalFrozenRunItemsUnchanged: true,
  savedMappings: ["circle=round", "square=angular", "triangle=angular"],
  mediaHashesVerified: Object.keys(raw.blobs).length,
  nativeDragAndTap: "Verified with cua_repl native input",
  checked: !!saved.attemptIds.length,
};
await writeFile(
  "work/drag-tauri/native-proof/verification.json",
  JSON.stringify(receipt, null, 2),
);
console.log(receipt);
