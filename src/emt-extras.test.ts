import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { blank } from "./model";
import {
  answerRun,
  demand,
  newItem,
  saveCollection,
  setItemMeta,
  setRunNote,
  startRun,
  submitRun,
  validateAssessmentWorkspace,
  validateItem,
  gradeChoice,
  keepCaseItems,
  blankFor,
  ruleFor,
  type ChoiceItem,
} from "./assessment";
import { validate } from "./storage";
import {
  buildAdaptive,
  buildMock,
  buildPractice,
  keepCases,
  placedItems,
  pool,
  sanitizeImported,
} from "./emt";
import { blobToRef, mapMedia, mediaRefs, REF } from "./media";
import { exportBackup, readBackup, needsModel2 } from "./backup";

const src = {
  id: "s",
  revision: "r1",
  title: "Synthetic source",
  excerpt: "SYNTHETIC passage, not clinical content.",
};
function ws() {
  const w = blank();
  w.sources = [
    {
      id: "s",
      title: "Synthetic source",
      location: "synthetic",
      author: "fixture",
      kind: "text",
      current: "r1",
      missing: false,
      revisions: [
        {
          id: "r1",
          text: src.excerpt,
          original: "x",
          name: "s.txt",
          modified: 1,
          created: 1,
        },
      ],
    },
  ];
  return w;
}
let n = 0;
function item(over: Partial<ChoiceItem> = {}): ChoiceItem {
  n++;
  return {
    ...newItem(src),
    id: "x" + n,
    prompt: `SYNTHETIC extras stem ${n}?`,
    options: [
      { id: "a", text: "Alpha " + n, rationale: "synthetic" },
      { id: "b", text: "Beta " + n, rationale: "synthetic" },
    ],
    key: ["b"],
    explanation: "synthetic",
    meta: { status: "reviewed" },
    ...over,
  };
}
const withItems = (items: ChoiceItem[]) =>
  saveCollection(ws(), { id: "c", title: "Synthetic", items, updated: 1 });

// The demand formula as it was before notes, stars, cases, images or numeric items.
const legacyDemand = (q: ChoiceItem) => {
  const base = [
    q.prompt,
    q.format,
    q.rule,
    q.options
      .map((o) => [o.id, o.text])
      .sort((a, b) => a[0].localeCompare(b[0])),
    q.format === "ordering" || q.format === "build-list"
      ? q.key
      : [...q.key].sort(),
  ];
  return JSON.stringify(
    q.rows
      ? [
          ...base,
          q.rows
            .map((r) => [r.id, r.text])
            .sort((a, b) => a[0].localeCompare(b[0])),
        ]
      : base,
  );
};

describe("old data and demand stay put", () => {
  it("demand of every item in both old fixtures matches the pre-change formula", async () => {
    const w1 = validate(
      JSON.parse(readFileSync("src/fixtures/old-v1-backup.json", "utf8")),
    );
    const w2 = (
      await readBackup(
        new Blob([readFileSync("src/fixtures/old-v2-backup.lumen.zip")]),
      )
    ).workspace;
    for (const w of [w1, w2]) {
      const items = [
        ...(w.questionCollections || []).flatMap((c) => c.items),
        ...(w.assessmentRuns || []).flatMap((r) => r.items),
      ];
      expect(items.length).toBeGreaterThan(0);
      for (const q of items) expect(demand(q)).toBe(legacyDemand(q));
      expect(needsModel2(w)).toBe(false);
      validateAssessmentWorkspace(w);
    }
  });
  it("learner state (star, note) never changes demand", () => {
    const q = item();
    expect(demand({ ...q, meta: { ...q.meta, starred: true } })).toBe(
      demand(q),
    );
  });
});

describe("notes and highlights", () => {
  const started = () => {
    let w = withItems([item(), item()]);
    const c = w.questionCollections![0];
    w = startRun(w, c, "practice", c.items);
    return { w, run: w.assessmentRuns![0], c };
  };
  it("saves with the run, survives a backup, and old runs have none", async () => {
    let { w, run, c } = started();
    expect(run.notes).toBeUndefined();
    w = setRunNote(w, run.id, c.items[0].id, {
      note: "SYNTHETIC note",
      highlights: ["stem 1", "stem 1", " "],
    });
    let r = w.assessmentRuns![0];
    expect(r.notes).toEqual({ [c.items[0].id]: "SYNTHETIC note" });
    expect(r.highlights).toEqual({ [c.items[0].id]: ["stem 1"] });
    validateAssessmentWorkspace(w);
    expect(needsModel2(w)).toBe(true);
    const out = await exportBackup(w, async () => undefined);
    const back = await readBackup(out.blob);
    expect(back.version).toBe(3);
    expect(back.workspace.assessmentRuns![0].notes).toEqual(r.notes);
    w = setRunNote(w, run.id, c.items[0].id, { note: "  ", highlights: [] });
    r = w.assessmentRuns![0];
    expect(r.notes).toBeUndefined();
    expect(r.highlights).toBeUndefined();
  });
  it("stays editable after submit and never touches grading", () => {
    let { w, run, c } = started();
    w = answerRun(w, run.id, c.items[0].id, ["b"]);
    w = submitRun(w, run.id);
    const before = JSON.stringify([
      w.assessmentRuns![0].responses,
      w.assessmentRuns![0].score,
      w.questionAttempts,
    ]);
    w = setRunNote(w, run.id, c.items[0].id, { note: "after the fact" });
    expect(w.assessmentRuns![0].notes![c.items[0].id]).toBe("after the fact");
    expect(
      JSON.stringify([
        w.assessmentRuns![0].responses,
        w.assessmentRuns![0].score,
        w.questionAttempts,
      ]),
    ).toBe(before);
    validateAssessmentWorkspace(w);
  });
  it("rejects strays", () => {
    const { w, run } = started();
    expect(() => setRunNote(w, run.id, "nope", { note: "x" })).toThrow();
    const bad = structuredClone(w);
    bad.assessmentRuns![0].notes = { nope: "x" };
    expect(() => validateAssessmentWorkspace(bad)).toThrow();
    bad.assessmentRuns![0].notes = { [run.items[0].id]: 5 as any };
    expect(() => validateAssessmentWorkspace(bad)).toThrow();
  });
});

describe("starred items", () => {
  it("star keeps revision, demand and history; unstar removes the key", () => {
    let w = withItems([item(), item()]);
    const c = w.questionCollections![0];
    w = startRun(w, c, "practice", c.items);
    const id = c.items[0].id;
    const before = w.questionCollections![0].items[0];
    w = setItemMeta(w, id, { starred: true });
    const after = w.questionCollections![0].items[0];
    expect(after.meta?.starred).toBe(true);
    expect(after.revision).toBe(before.revision);
    expect(demand(after)).toBe(demand(before));
    expect(w.assessmentRuns![0].items[0]).toEqual(before);
    validateAssessmentWorkspace(w);
    w = setItemMeta(w, id, { starred: undefined });
    expect(w.questionCollections![0].items[0].meta).toEqual({
      status: "reviewed",
    });
    // re-saving the collection with only a star changed keeps the revision
    const edited = structuredClone(w.questionCollections![0]);
    edited.items[1].meta = { ...edited.items[1].meta, starred: true };
    expect(
      saveCollection(w, edited).questionCollections![0].items[1].revision,
    ).toBe(1);
  });
  it("Starred only narrows every builder path and survives a v3 backup", async () => {
    let w = withItems([item(), item(), item()]);
    expect(pool(w, { starred: true })).toHaveLength(0);
    w = setItemMeta(w, w.questionCollections![0].items[1].id, {
      starred: true,
    });
    expect(pool(w, { starred: true }).map((p) => p.q.id)).toEqual([
      w.questionCollections![0].items[1].id,
    ]);
    expect(buildPractice(w, { starred: true }, 5, "even").items).toHaveLength(
      1,
    );
    expect(buildPractice(w, {}, 5, "even").items).toHaveLength(3);
    expect(needsModel2(w)).toBe(true);
    const back = await readBackup(
      (await exportBackup(w, async () => undefined)).blob,
    );
    expect(back.version).toBe(3);
    expect(back.workspace.questionCollections![0].items[1].meta?.starred).toBe(
      true,
    );
  });
  it("an imported draft cannot arrive starred", () => {
    expect(
      sanitizeImported({ ...item(), meta: { starred: true } }, "b").meta
        .starred,
    ).toBeUndefined();
  });
});

describe("shared case stems", () => {
  const caseItem = (
    cid: string,
    text = "SYNTHETIC shared stem about gadgets.",
  ) => item({ case: { id: cid, text } });
  it("validates, changes demand, and bumps the revision when the stem changes", () => {
    const q = caseItem("k1");
    validateItem(q);
    expect(demand(q)).not.toBe(demand({ ...q, case: undefined }));
    expect(() => validateItem({ ...q, case: { id: "", text: "x" } })).toThrow();
    expect(() =>
      validateItem({ ...q, case: { id: "k", text: "x", extra: 1 } as any }),
    ).toThrow();
    let w = withItems([q]);
    const edited = structuredClone(w.questionCollections![0]);
    edited.items[0].case!.text = "SYNTHETIC changed stem";
    expect(
      saveCollection(w, edited).questionCollections![0].items[0].revision,
    ).toBe(2);
  });
  it("keeps case siblings adjacent, in collection order, without pulling in unchosen ones", () => {
    const items = [
      item(),
      caseItem("k1"),
      item(),
      caseItem("k1"),
      item(),
      caseItem("k2"),
      caseItem("k1"),
    ];
    const w = withItems(items);
    const placed = placedItems(w);
    const differentCases = [
      { ...placed[1], collectionId: "a|b", q: { ...placed[1].q, case: { ...placed[1].q.case!, id: "c" } } },
      placed[0],
      { ...placed[3], collectionId: "a", q: { ...placed[3].q, case: { ...placed[3].q.case!, id: "b|c" } } },
    ];
    expect(keepCases(w, differentCases)).toEqual(differentCases);
    const scrambled = [
      placed[3],
      placed[0],
      placed[5],
      placed[1],
      placed[2],
      placed[6],
    ];
    const out = keepCases(w, scrambled).map((p) => p.q.id);
    expect(out).toEqual(
      [placed[1], placed[3], placed[6], placed[0], placed[5], placed[2]].map(
        (p) => p.q.id,
      ),
    );
    expect(out).toHaveLength(scrambled.length);
    for (let i = 0; i < 20; i++) {
      const ids = buildPractice(w, {}, 7, "even").items.map(
        (p) => p.q.case?.id ?? "",
      );
      const firsts = ids.filter((x, j) => x && ids.indexOf(x) === j);
      for (const k of firsts) {
        const a = ids.indexOf(k),
          b = ids.lastIndexOf(k);
        expect(ids.slice(a, b + 1).every((x) => x === k)).toBe(true);
      }
      const t = buildAdaptive(w, {}, 7).items.map((p) => p.q.case?.id ?? "");
      expect(t.filter((x) => x === "k1").length).toBe(3);
    }
  });
  it("runs, grades and validates with the case in the frozen item", () => {
    let w = withItems([caseItem("k1"), caseItem("k1")]);
    const c = w.questionCollections![0];
    w = startRun(w, c, "test", c.items);
    const r = w.assessmentRuns![0];
    expect(r.items.every((q) => q.case?.id === "k1")).toBe(true);
    w = answerRun(w, r.id, c.items[0].id, ["b"]);
    w = submitRun(w, r.id);
    expect(w.assessmentRuns![0].score).toBe(1);
    validateAssessmentWorkspace(w);
    expect(needsModel2(w)).toBe(true);
    void buildMock;
  });
});

describe("image stems", () => {
  const png = () =>
    new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4])], {
      type: "image/png",
    });
  it("needs alt text and stored media, and changes demand", async () => {
    const { ref } = await blobToRef(png());
    const q = item({
      image: { src: ref, alt: "SYNTHETIC diagram of a widget" },
    });
    validateItem(q);
    expect(demand(q)).not.toBe(demand({ ...q, image: undefined }));
    expect(() =>
      validateItem({ ...q, image: { src: ref, alt: " " } }),
    ).toThrow();
    expect(() =>
      validateItem({ ...q, image: { src: "https://x.test/a.png", alt: "a" } }),
    ).toThrow();
    expect(() =>
      validateItem({ ...q, image: { src: ref, alt: "a", extra: 1 } as any }),
    ).toThrow();
    // alt text is for accessibility only, so it does not reset evidence
    expect(demand({ ...q, image: { src: ref, alt: "other words" } })).toBe(
      demand(q),
    );
  });
  it("media walks reach collections, runs, attempts and drafts; backups carry the file", async () => {
    const { ref, stored } = await blobToRef(png());
    let w = withItems([
      item({ image: { src: ref, alt: "SYNTHETIC alt" } }),
      item(),
    ]);
    const c = w.questionCollections![0];
    w = startRun(w, c, "practice", c.items);
    const run = w.assessmentRuns![0];
    w = answerRun(w, run.id, c.items[0].id, ["b"]);
    w = submitRun(w, run.id);
    w = {
      ...w,
      questionDrafts: [
        {
          id: "d",
          collectionId: "dc",
          updated: 1,
          body: JSON.stringify({
            id: "dc",
            title: "t",
            updated: 1,
            items: [{ ...item(), id: "dq", image: { src: ref, alt: "a" } }],
          }),
        },
      ],
    };
    expect([...mediaRefs(w)]).toEqual([ref]);
    expect([
      ...mediaRefs({ ...blank(), questionDrafts: w.questionDrafts }),
    ]).toEqual([ref]);
    expect(mapMedia(w, (v) => v)).toBe(w);
    const hash = ref.slice(REF.length);
    const exported = await exportBackup(w, async (h) =>
      h === hash ? stored : undefined,
    );
    expect(exported.missing).toEqual([]);
    const back = await readBackup(exported.blob);
    expect(back.version).toBe(3);
    expect(back.blobs.get(hash)?.size).toBe(stored.size);
    expect(back.workspace.questionCollections![0].items[0].image?.src).toBe(
      ref,
    );
    validateAssessmentWorkspace(back.workspace);
    // inline data URLs become refs when externalized
    const url = "data:image/png;base64,iVBORw0KAQID";
    const inline = withItems([item({ image: { src: url, alt: "SYNTHETIC" } })]);
    const { externalize } = await import("./media");
    const ext = await externalize(inline);
    expect(ext.blobs.size).toBe(1);
    expect(
      ext.workspace.questionCollections![0].items[0].image!.src.startsWith(REF),
    ).toBe(true);
  });
});

describe("calculation items with units", () => {
  const calc = (over: Partial<ChoiceItem> = {}): ChoiceItem =>
    item({
      format: "numeric",
      rule: "numeric-tolerance-v1",
      prompt: "SYNTHETIC: widgets weigh 2.5 each; what do 4 weigh?",
      options: [{ id: "u", text: "kg", rationale: "" }],
      key: ["10", "0.5"],
      ...over,
    });
  it("grades within the tolerance, allows a typed unit, and never throws on partial input", () => {
    const q = calc();
    validateItem(q);
    expect(ruleFor("numeric")).toBe("numeric-tolerance-v1");
    for (const ok of ["10", " 9.5 ", "10.5", "10 kg", "10KG", "+10.0", "1e1"])
      expect(gradeChoice(q, [ok])).toBe(true);
    for (const no of [
      "9.49",
      "10.51",
      "-",
      "1.",
      "",
      "abc",
      "10 g",
      "1,0",
      "NaN",
      "Infinity",
    ])
      expect(gradeChoice(q, [no])).toBe(false);
    expect(gradeChoice(q, [])).toBe(false);
    expect(() => gradeChoice(q, ["1", "2"])).toThrow();
    expect(gradeChoice(calc({ key: ["10", "0"] }), ["10"])).toBe(true);
    expect(gradeChoice(calc({ key: ["10", "0"] }), ["10.001"])).toBe(false);
    expect(gradeChoice(calc({ key: ["-3.5", "0.25"] }), ["-3.6"])).toBe(true);
  });
  it("rejects malformed keys, extra options and the wrong rule", () => {
    expect(() => validateItem(calc({ key: ["10"] }))).toThrow();
    expect(() => validateItem(calc({ key: ["ten", "1"] }))).toThrow();
    expect(() => validateItem(calc({ key: ["10", "-1"] }))).toThrow();
    expect(() =>
      validateItem(
        calc({
          options: [
            { id: "u", text: "kg", rationale: "" },
            { id: "v", text: "g", rationale: "" },
          ],
        }),
      ),
    ).toThrow();
    expect(() => validateItem(calc({ rule: "accepted-text-v1" }))).toThrow();
    expect(() =>
      validateItem(calc({ options: [{ id: "u", text: "", rationale: "" }] })),
    ).toThrow();
    expect(() => validateItem(blankFor("numeric", src))).toThrow();
  });
  it("value and tolerance are not interchangeable in demand", () => {
    expect(demand(calc({ key: ["5", "1"] }))).not.toBe(
      demand(calc({ key: ["1", "5"] })),
    );
  });
  it("runs, submits, validates, restores in a v3 backup and stays out of the mock exam", async () => {
    let w = withItems([
      calc({
        meta: {
          status: "reviewed",
          nremtDomain: "operations",
          target: "nremt",
        },
      }),
    ]);
    const c = w.questionCollections![0];
    w = startRun(w, c, "test", c.items);
    const id = w.assessmentRuns![0].id;
    w = answerRun(w, id, c.items[0].id, ["10 kg"]);
    w = submitRun(w, id);
    expect(w.assessmentRuns![0].score).toBe(1);
    validateAssessmentWorkspace(w);
    expect(buildMock(w, 70).items).toHaveLength(0);
    expect(buildPractice(w, {}, 5, "format-mix").items).toHaveLength(1);
    expect(needsModel2(w)).toBe(true);
    const back = await readBackup(
      (await exportBackup(w, async () => undefined)).blob,
    );
    expect(back.version).toBe(3);
    validateAssessmentWorkspace(back.workspace);
  });
});

describe("later review fixes", () => {
  it("keepCaseItems keeps siblings together in collection order after a shuffle", () => {
    const k = (id: string, c?: string) =>
      item({ id, ...(c ? { case: { id: c, text: "SYNTHETIC stem" } } : {}) });
    const order = [
      k("a", "c1"),
      k("b"),
      k("c", "c1"),
      k("d", "c2"),
      k("e", "c1"),
      k("f", "c2"),
    ];
    const shuffled = [
      order[4],
      order[1],
      order[3],
      order[0],
      order[5],
      order[2],
    ];
    expect(keepCaseItems(shuffled, order).map((q) => q.id)).toEqual([
      "a",
      "c",
      "e",
      "b",
      "d",
      "f",
    ]);
    expect(keepCaseItems(order.slice(1, 3), order).map((q) => q.id)).toEqual([
      "b",
      "c",
    ]);
  });
  it("a status edit through the metadata editor path keeps the star", () => {
    let w = withItems([item()]);
    const id = w.questionCollections![0].items[0].id;
    w = setItemMeta(w, id, { starred: true });
    const meta = {
      ...w.questionCollections![0].items[0].meta,
      status: "disputed" as const,
    };
    w = setItemMeta(w, id, meta, true);
    expect(w.questionCollections![0].items[0].meta).toEqual({
      status: "disputed",
      starred: true,
    });
  });
});
