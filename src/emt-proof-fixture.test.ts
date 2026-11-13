// Writes obviously synthetic proof fixtures into work/emt-proof/ (git-ignored).
// Runs only when EMT_PROOF_OUT is set: EMT_PROOF_OUT=work/emt-proof npx vitest run src/emt-proof-fixture.test.ts
import { it } from "vitest";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { blobToRef } from "./media";
import { blank } from "./model";
import {
  saveCollection,
  newItem,
  type ChoiceItem,
  type DomainId,
} from "./assessment";
import { exportBackup } from "./backup";
import { DOMAIN_LABEL } from "./emt";

const out = process.env.EMT_PROOF_OUT;
it.skipIf(!out)("writes the synthetic EMT proof library", async () => {
  mkdirSync(out!, { recursive: true });
  for (const name of ["old-v1-backup.json", "old-v2-backup.lumen.zip"]) {
    copyFileSync(new URL(`./fixtures/${name}`, import.meta.url), join(out!, name));
  }

  let w = blank();
  const text =
    "SYNTHETIC SOURCE. This is an engineering fixture, not clinical or textbook content. Widgets are sorted by color. Gadgets are sorted by size.";
  w.sources = [
    {
      id: "src",
      title: "SYNTHETIC source (not clinical)",
      location: "synthetic",
      author: "fixture",
      kind: "text",
      current: "r1",
      missing: false,
      revisions: [
        {
          id: "r1",
          text,
          original: text,
          name: "synthetic.txt",
          modified: 1,
          created: 1,
        },
      ],
    },
  ];
  const source = {
    id: "src",
    revision: "r1",
    title: "SYNTHETIC source (not clinical)",
    excerpt: "Widgets are sorted by color.",
  };
  const domains: DomainId[] = [
    "scene-size-up",
    "primary-assessment",
    "secondary-assessment",
    "treatment-transport",
    "operations",
  ];
  let n = 0;
  const mk = (d: DomainId | undefined, i: number): ChoiceItem => {
    n++;
    const base = {
      ...newItem(source),
      id: `syn-${n}`,
      explanation: "SYNTHETIC explanation: widgets are sorted by color.",
      hints: ["SYNTHETIC hint."],
    };
    const opts = (k: number) =>
      Array.from({ length: k }, (_, j) => ({
        id: "o" + j,
        text: `Synthetic option ${n}-${j + 1}`,
        rationale: `SYNTHETIC rationale ${n}-${j + 1}`,
      }));
    const meta = d
      ? {
          nremtDomain: d,
          aaosChapter: 3 + (i % 4),
          mentalAction: "branch selection",
          status: "reviewed" as const,
          keyOrigin: "learner" as const,
        }
      : undefined;
    let q: ChoiceItem;
    if (i % 12 === 5)
      q = {
        ...base,
        format: "multiple-response",
        prompt: `SYNTHETIC MR ${n}: select the two synthetic widgets.`,
        options: opts(5),
        key: ["o1", "o3"],
      };
    else if (i % 12 === 7)
      q = {
        ...base,
        format: "options-table",
        rule: "exact-table-v1",
        prompt: `SYNTHETIC table ${n}: place each row.`,
        options: opts(2),
        rows: [
          { id: "r1", text: `Synthetic row ${n}-A`, rationale: "SYNTHETIC" },
          { id: "r2", text: `Synthetic row ${n}-B`, rationale: "SYNTHETIC" },
        ],
        key: ["r1=o0", "r2=o1"],
      };
    else if (i % 12 === 9)
      q = {
        ...base,
        format: "ordering",
        rule: "exact-sequence-v1",
        prompt: `SYNTHETIC ordering ${n}: order the synthetic steps.`,
        options: opts(4),
        key: ["o2", "o0", "o3", "o1"],
      };
    else if (i % 12 === 10)
      q = {
        ...base,
        format: "build-list",
        rule: "exact-sequence-v1",
        prompt: `SYNTHETIC build list ${n}: build the synthetic list.`,
        options: opts(5),
        key: ["o4", "o1", "o2"],
      };
    else if (i % 12 === 11)
      q = {
        ...base,
        format: "fill-blank",
        rule: "accepted-text-v1",
        prompt: `SYNTHETIC fill ${n}: widgets are sorted by ____.`,
        options: [
          { id: "o0", text: "color", rationale: "" },
          { id: "o1", text: "colour", rationale: "" },
        ],
        key: ["o0", "o1"],
      };
    else if (i % 12 === 3)
      q = {
        ...base,
        prompt: `SYNTHETIC true or false ${n}: widgets are sorted by color.`,
        options: [
          { id: "o0", text: "True", rationale: "SYNTHETIC true" },
          { id: "o1", text: "False", rationale: "SYNTHETIC false" },
        ],
        key: ["o0"],
      };
    else
      q = {
        ...base,
        prompt: `SYNTHETIC question ${n}: which synthetic option is right?`,
        options: opts(4),
        key: ["o" + (i % 4)],
      };
    if (meta) {
      if (i % 5 === 0)
        (((meta as any).status = "verified"),
          ((meta as any).authority = [
            {
              id: "a" + n,
              kind: "instructor",
              title: "SYNTHETIC key sheet",
              date: "2026-01-01",
              note: "",
            },
          ]));
      q.meta = meta;
    }
    return q;
  };
  for (const d of domains)
    w = saveCollection(w, {
      id: "c-" + d,
      title: "EMT · " + DOMAIN_LABEL[d],
      items: Array.from({ length: 30 }, (_, i) => mk(d, i)),
      updated: 1,
    });
  w = saveCollection(w, {
    id: "c-va",
    title: "EMT Virginia",
    items: [mk(undefined, 0), mk(undefined, 1), mk(undefined, 2)].map((q) => ({
      ...q,
      meta: {
        status: "reviewed" as const,
        keyOrigin: "learner" as const,
        jurisdiction: "virginia" as const,
        target: "course-final" as const,
      },
    })),
    updated: 1,
  });
  const { blob } = await exportBackup(w, async () => undefined);
  writeFileSync(
    out + "/emt-synthetic.lumen.zip",
    Buffer.from(await blob.arrayBuffer()),
  );
  const draftItem = (i: number) => ({
    ...newItem({
      id: "",
      revision: "",
      title: "SYNTHETIC import (unbound)",
      excerpt: "",
    }),
    id: `imp-batch:${i}`,
    prompt: `SYNTHETIC imported ${i}: pick the synthetic answer.`,
    options: [
      { id: "a", text: "Synthetic A " + i, rationale: "" },
      { id: "b", text: "Synthetic B " + i, rationale: "" },
    ],
    key: ["a"],
    meta: {
      status: "draft",
      keyOrigin: "agent",
      batchId: "imp-batch",
      target: "both",
    },
  });
  writeFileSync(
    out + "/synthetic-import.draft.json",
    JSON.stringify({
      id: "imp-batch",
      title: "SYNTHETIC import batch",
      items: [1, 2, 3].map(draftItem),
      updated: 0,
    }),
  );

  // Extras: starred, case stems, an image stem and a calculation item. Kept in their own
  // backup and collection so the main proof's counts and random draws are unchanged.
  const png = (wd: number, ht: number) => {
    const crcT = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc = (b: Buffer) => {
      let c = 0xffffffff;
      for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (t: string, d: Buffer) => {
      const h = Buffer.alloc(8);
      h.writeUInt32BE(d.length);
      h.write(t, 4);
      const c = Buffer.alloc(4);
      c.writeUInt32BE(crc(Buffer.concat([h.subarray(4), d])));
      return Buffer.concat([h, d, c]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(wd, 0);
    ihdr.writeUInt32BE(ht, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const raw = Buffer.alloc((wd * 3 + 1) * ht);
    for (let y = 0; y < ht; y++)
      for (let x = 0; x < wd; x++) {
        const o = y * (wd * 3 + 1) + 1 + x * 3;
        raw[o] = (x * 255) / wd;
        raw[o + 1] = (y * 255) / ht;
        raw[o + 2] = 160;
      }
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  };
  writeFileSync(out + "/probe.png", png(240, 120));
  const pngBlob = new Blob([png(240, 120)], { type: "image/png" });
  const { ref, stored } = await blobToRef(pngBlob);
  const ex = (id: string, over: Partial<ChoiceItem>): ChoiceItem => ({
    ...newItem(source),
    id,
    explanation: "SYNTHETIC explanation.",
    hints: [],
    meta: {
      status: "reviewed",
      keyOrigin: "learner",
      nremtDomain: "operations",
      aaosChapter: 2,
      mentalAction: "branch selection",
    },
    options: [
      { id: "a", text: "Synthetic A " + id, rationale: "SYNTHETIC a" },
      { id: "b", text: "Synthetic B " + id, rationale: "SYNTHETIC b" },
    ],
    key: ["b"],
    ...over,
  });
  const kase = {
    id: "Case K1",
    text: "SYNTHETIC CASE STEM: a made-up scene with three gadgets and one widget.",
  };
  const extras = [
    ex("ex-case-1", {
      prompt: "SYNTHETIC case question one: which is right?",
      case: kase,
    }),
    ex("ex-case-2", {
      prompt: "SYNTHETIC case question two: which is right?",
      case: kase,
    }),
    ex("ex-plain", { prompt: "SYNTHETIC plain question: which is right?" }),
    ex("ex-image", {
      prompt: "SYNTHETIC image question: what does the picture show?",
      image: {
        src: ref,
        alt: "SYNTHETIC gradient picture used as a test image",
      },
    }),
    ex("ex-calc", {
      prompt: "SYNTHETIC calculation: 4 widgets weigh 2.5 each. Total weight?",
      format: "numeric",
      rule: "numeric-tolerance-v1",
      options: [{ id: "u", text: "kg", rationale: "" }],
      key: ["10", "0.5"],
    }),
  ];
  let w2 = blank();
  w2.sources = w.sources;
  w2 = saveCollection(w2, {
    id: "c-extra",
    title: "Extras (synthetic)",
    items: extras,
    updated: 1,
  });
  const out2 = await exportBackup(w2, async (h) =>
    h === ref.slice(11) ? stored : undefined,
  );
  writeFileSync(
    out + "/extras-synthetic.lumen.zip",
    Buffer.from(await out2.blob.arrayBuffer()),
  );
});
