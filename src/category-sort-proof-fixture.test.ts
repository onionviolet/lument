// Optional synthetic full-app fixture, not learner content.
import { it, expect } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { blank, newSet, newCard } from "./model";
import { newItem, saveCollection, startRun, answerRun } from "./assessment";
import { externalize } from "./media";
import { exportBackup, readBackup } from "./backup";
const out = process.env.CATEGORY_PROOF_OUT;
it.skipIf(!out)(
  "exports a partially answered synthetic category run and media",
  async () => {
    let w = blank();
    w.sources = [
      {
        id: "s",
        title: "SYNTHETIC shapes",
        location: "synthetic",
        author: "fixture",
        kind: "text",
        current: "r",
        missing: false,
        revisions: [
          {
            id: "r",
            text: "SYNTHETIC: circles are round; triangles and squares have corners.",
            original: "SYNTHETIC",
            name: "shapes.txt",
            created: 1,
            modified: 1,
          },
        ],
      },
    ];
    const q = {
      ...newItem({
        id: "s",
        revision: "r",
        title: "SYNTHETIC shapes",
        excerpt:
          "SYNTHETIC: circles are round; triangles and squares have corners.",
      }),
      id: "sort-one",
      prompt: "SYNTHETIC: classify these shapes.",
      format: "category-sort" as const,
      rule: "exact-table-v1" as const,
      options: [
        { id: "round", text: "Round", rationale: "Round shapes." },
        {
          id: "angular",
          text: "Has corners",
          rationale: "Shapes with corners.",
        },
        {
          id: "empty",
          text: "Neither (may be empty)",
          rationale: "Neither kind.",
        },
      ],
      rows: [
        {
          id: "circle",
          text: "Circle token",
          rationale:
            "Round: no corners. Has corners is wrong because a circle has none.",
        },
        {
          id: "triangle",
          text: "Triangle token",
          rationale: "Has corners: three corners.",
        },
        {
          id: "square",
          text: "Square token with a deliberately long label to check wrapping on narrow screens",
          rationale: "Has corners: four corners.",
        },
      ],
      key: ["circle=round", "triangle=angular", "square=angular"],
      explanation: "SYNTHETIC: classify by the presence of corners.",
      meta: { status: "reviewed" as const, keyOrigin: "learner" as const },
    };
    const collection = {
      id: "sort-fixture",
      title: "SYNTHETIC sorting",
      items: [
        q,
        { ...q, id: "sort-two", prompt: "SYNTHETIC: second sorting question." },
      ],
      updated: 1,
    };
    w = saveCollection(w, collection);
    w = startRun(
      w,
      collection,
      "practice",
      collection.items,
      undefined,
      Date.now(),
    );
    w = answerRun(w, w.assessmentRuns!.at(-1)!.id, q.id, ["circle=angular"]);
    const set = newSet("SYNTHETIC media preservation");
    const card = newCard();
    card.term = "Synthetic image";
    card.definition = "A pixel";
    card.termImage =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
    set.cards = [card];
    w.sets = [set];
    const normalized = await externalize(w);
    const backup = await exportBackup(normalized.workspace, async (hash) =>
      normalized.blobs.get(hash),
    );
    expect(backup.missing).toEqual([]);
    const restored = await readBackup(backup.blob);
    mkdirSync(out!, { recursive: true });
    writeFileSync(
      `${out}/synthetic.lumen.zip`,
      new Uint8Array(await backup.blob.arrayBuffer()),
    );
    writeFileSync(`${out}/inline.json`, JSON.stringify(w));
    writeFileSync(`${out}/expected.json`, JSON.stringify(restored.workspace));
  },
);
