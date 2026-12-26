import { describe, it, expect, vi, afterEach } from "vitest";
import {
  acceptArtifact,
  buildPayload,
  configuration,
  utf8Bytes,
  checkRequestSize,
  readCapped,
  discardedDraftCards,
  statusAfterEdit,
  makeArtifact,
  parseDraft,
  requestGeneration,
  retrieve,
  route,
} from "./ai";
import { backup, merge, validate } from "./storage";
import { blank, type AIProvider } from "./model";
import { demo } from "./demo";
const p: AIProvider = {
  id: "device",
  name: "Device model",
  adapter: "openai",
  endpoint: "http://127.0.0.1:8080/v1/chat/completions",
  model: "fixture",
  locality: "device",
  capabilities: ["text", "structured", "offline"],
  permitted: true,
  enabled: true,
  contextChars: 24000,
  quality: 3,
  cost: 0,
  latency: 3,
};
const external: AIProvider = {
  ...p,
  id: "external",
  name: "Gateway",
  endpoint: "http://127.0.0.1:11435/api/chat",
  adapter: "gateway",
  locality: "external",
  quality: 10,
};
const w = demo(),
  s = w.sources[0],
  r = s.revisions[0];
const context = [
  {
    kind: "source" as const,
    id: s.id,
    title: s.title,
    text: r.text,
    revision: r.id,
  },
];
const practice = JSON.stringify({
  title: "Source practice",
  cards: [
    {
      term: "Question",
      definition: "Answer",
      explanation: "Supported excerpt",
      sourceId: s.id,
    },
  ],
});
describe("generated study sheets", () => {
  const sheet = (q: object = {}) =>
    JSON.stringify({
      title: "Counting",
      styles: [{ id: "s1", name: "Product rule", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
      questions: [
        { id: "Q1", style: "s1", prompt: "3 shirts, 2 pants: outfits?", steps: ["3 × 2 = **6**"], teach: "Stages multiply.", sourceId: s.id,
          visual: { kind: "slots", items: [["shirt", 3], ["pants", 2]] }, ...q },
      ],
    });
  it("parses a cited sheet, sets provenance itself, and keeps it without creating learning objects", () => {
    const a = makeArtifact(p, "study-sheet", context, "Teach counting", sheet());
    const d = parseDraft(a);
    expect(d.type).toBe("study-sheet");
    if (d.type === "study-sheet") {
      expect(d.sheet.id).toBe(a.id);
      expect(d.sheet.source.note).toMatch(/Unverified/);
    }
    expect(() => acceptArtifact({ ...w, artifacts: [a] }, a)).toThrow(/Review/);
    const reviewed = { ...a, status: "reviewed" as const };
    const next = acceptArtifact({ ...w, artifacts: [reviewed] }, reviewed);
    expect(next.artifacts![0].status).toBe("accepted");
    expect(next.sets).toEqual(w.sets);
    expect(next.evidence).toEqual(w.evidence);
  });
  it("refuses uncited questions, executable fields and oversized pictures", () => {
    const make = (b: string) => makeArtifact(p, "study-sheet", context, "", b);
    expect(() => parseDraft(make(sheet({ sourceId: "invented" })))).toThrow(/selected source/);
    expect(() => parseDraft(make(sheet({ onclick: "x()" })))).toThrow(/Unknown/);
    expect(() => parseDraft(make(sheet({ visual: { kind: "pascal", rows: 500 } })))).toThrow(/rows/);
    expect(() => parseDraft(make(sheet({ visual: { kind: "chips", items: [{ t: "a", bg: "red;x" }] } })))).toThrow(/chips/);
    expect(() => parseDraft(make(JSON.stringify({ ...JSON.parse(sheet()), source: { label: "x" } })))).toThrow(/Unknown/);
  });
});
describe("generated question format checks", () => {
  const item = (format: string, count: number, key: string[]) => ({
    prompt: "Choose the matching entries", format,
    options: Array.from({length: count}, (_, i) => ({id: String(i), text: `Option ${i}`, rationale: `Reason ${i}`})),
    key, rule: "exact-set-v1", hints: [], explanation: "Review against the source.", sourceId: s.id,
  });
  const draft = (q: object, request: string) => makeArtifact(p, "assessment", context, request, JSON.stringify({title:"Draft", items:[q]}));
  it("rejects formats outside the requested batch", () => {
    expect(() => parseDraft(draft(item("single-choice", 4, ["0"]), "[Lumen-formats:options-table]"))).toThrow(/requested formats/);
  });
  it("checks NREMT option counts without imposing those counts on a general course", () => {
    const question = item("multiple-response", 4, ["0", "1"]);
    expect(() => parseDraft(draft(question, "[Lumen-formats:multiple-response]"))).not.toThrow();
    expect(() => parseDraft(draft(question, "[Lumen-formats:multiple-response] [Lumen-target:nremt-emt]"))).toThrow(/NREMT/);
    expect(() => parseDraft(draft(item("single-choice", 3, ["0"]), "[Lumen-target:nremt-emt]"))).toThrow(/NREMT/);
    expect(() => parseDraft(draft(item("multiple-response", 5, ["0", "1"]), "[Lumen-target:nremt-emt]"))).not.toThrow();
  });
});
afterEach(() => vi.unstubAllGlobals());
describe("AI authority and privacy boundaries", () => {
  it("routes by capability and privacy; no remote fallback under local only or offline", () => {
    const c = { ...configuration(blank()), providers: [external, p] };
    expect(route(c, "practice", 100).provider.id).toBe("device");
    expect(
      route({ ...c, policy: "best-available" }, "practice", 100).provider.id,
    ).toBe("external");
    expect(
      route({ ...c, policy: "best-available" }, "practice", 100, true).provider
        .id,
    ).toBe("device");
    expect(
      route({ ...c, policy: "best-available" }, "practice", 100, false, false)
        .provider.id,
    ).toBe("device");
    expect(() =>
      route({ ...c, providers: [external] }, "explain", 100),
    ).toThrow();
    expect(() =>
      route(
        { ...c, providers: [{ ...p, capabilities: ["text"] }] },
        "practice",
        100,
      ),
    ).toThrow();
    expect(() =>
      route({ ...c, routes: { practice: "external" } }, "practice", 100),
    ).toThrow();
    expect(() => route(c, "practice", 25000)).toThrow();
  });
  it("sends only selected context and restricts assessment disclosure", () => {
    const payload = buildPayload(
      p,
      "explain",
      context,
      "Explain this",
      "socratic",
    );
    expect(payload.messages[1].content).not.toContain(
      w.notes[0]?.body || "private-secret",
    );
    expect(JSON.parse(payload.messages[1].content).context).toEqual(context);
    expect(() =>
      buildPayload(p, "hint", context, "", "guided", "assessment"),
    ).toThrow();
  });
  it("preserves original output and context; acceptance requires review and never creates evidence", () => {
    const a = makeArtifact(p, "practice", context, "Make practice", practice);
    expect(() => acceptArtifact({ ...w, artifacts: [a] }, a)).toThrow();
    const reviewed = { ...a, status: "reviewed" as const };
    const next = acceptArtifact({ ...w, artifacts: [reviewed] }, reviewed);
    expect(next.sets.at(-1)?.cards[0].sourceRevision).toBe(r.id);
    expect(next.sets.at(-1)?.cards[0].artifactId).toBe(a.id);
    expect(next.sessions).toEqual(w.sessions);
    expect(next.reviews).toEqual(w.reviews);
    expect(next.evidence).toEqual(w.evidence);
    expect(() => acceptArtifact(next, next.artifacts![0])).toThrow();
    expect(next.artifacts![0].original).toBe(practice);
  });
  it("refuses fabricated citations, unknown activity code and invalid numbers before any mutation", () => {
    const a = makeArtifact(p, "practice", context, "", practice);
    expect(() =>
      parseDraft({ ...a, body: practice.replace(s.id, "invented") }),
    ).toThrow();
    const course = {
      title: "Path",
      subject: "Math",
      description: "Source grounded",
      objectives: [
        {
          title: "Objective",
          sourceId: s.id,
          reuseSetId: "",
          cards: JSON.parse(practice).cards,
          activity: {
            title: "Calculate",
            kind: "number",
            prompt: "2+2?",
            answer: "4",
            explanation: "2+2=4",
            hint: "Add",
            sourceId: s.id,
            tolerance: 0,
          },
        },
      ],
    };
    const draft = makeArtifact(
      p,
      "course",
      context,
      "",
      JSON.stringify(course),
    );
    expect(parseDraft(draft).type).toBe("course");
    course.objectives[0].activity.answer = "NaN";
    expect(() =>
      parseDraft({ ...draft, body: JSON.stringify(course) }),
    ).toThrow();
    course.objectives[0].activity.answer = "4";
    (course.objectives[0].activity as any).execute = "fetch(secret)";
    expect(() =>
      parseDraft({ ...draft, body: JSON.stringify(course) }),
    ).toThrow();
  });
  it("round trips legacy data and extensions and rejects malformed metadata or credentials", () => {
    expect(validate(backup(w))).toEqual(w);
    const a = makeArtifact(p, "explain", context, "", "Draft");
    const next = {
      ...w,
      ai: { ...configuration(w), providers: [p] },
      artifacts: [a],
    };
    expect(validate(backup(next))).toEqual(next);
    expect(merge(blank(), next)).toEqual({
      ...next,
      ai: undefined,
      preferences: blank().preferences,
    });
    expect(() =>
      validate(
        backup({
          ...next,
          ai: { ...next.ai, providers: [{ ...p, apiKey: "secret" } as any] },
        }),
      ),
    ).toThrow();
    expect(() =>
      validate(
        backup({
          ...next,
          artifacts: [{ ...a, context: [{ ...context[0], text: 22 } as any] }],
        }),
      ),
    ).toThrow();
    expect(() => merge(next, { ...blank(), artifacts: [a] })).toThrow();
  });
  it("accepts selected learner notes as card provenance without inventing a source", () => {
    const note = {
      id: "learner-note",
      title: "Private notation",
      body: "A derivative measures local change.",
      created: 1,
      updated: 1,
      authorship: "learner" as const,
      reviewed: true,
    };
    const body = JSON.stringify({
      title: "From my notes",
      cards: [
        {
          term: "Derivative",
          definition: "Local change",
          explanation: "From the selected note",
          noteId: note.id,
        },
      ],
    });
    const a = {
      ...makeArtifact(
        p,
        "practice",
        [{ kind: "note", id: note.id, title: note.title, text: note.body }],
        "",
        body,
      ),
      status: "reviewed" as const,
    };
    const before = { ...blank(), notes: [note], artifacts: [a] };
    const next = acceptArtifact(before, a);
    expect(next.sets[0].cards[0].noteId).toBe(note.id);
    expect(next.sets[0].cards[0].sourceId).toBeUndefined();
    expect(next.notes[0]).toEqual(note);
    expect(() => acceptArtifact({ ...before, notes: [] }, a)).toThrow();
    expect(validate(backup(next))).toEqual(next);
  });
  it("uses local retrieval without mutating saved sources", () => {
    const before = structuredClone(w);
    expect(retrieve(w, s.title).length).toBeGreaterThan(0);
    expect(w).toEqual(before);
  });
  it("honors cancellation before dispatch and after an in-flight mock response", async () => {
    const controller = new AbortController();
    const payload = buildPayload(p, "explain", context, "", "guided");
    const fetcher = vi.fn(async () => {
      controller.abort();
      return new Response(JSON.stringify({ choices: [{ message: { content: "Synthetic draft" } }] }));
    });
    vi.stubGlobal("fetch", fetcher);
    try {
      await expect(requestGeneration(p, payload, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
      await expect(requestGeneration(p, payload, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("omits browser credentials, refuses redirects and preserves provider errors", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "A draft" } }] }),
        ),
      );
    vi.stubGlobal("fetch", fetcher);
    const payload = buildPayload(p, "explain", context, "", "guided");
    expect(await requestGeneration(p, payload)).toBe("A draft");
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      credentials: "omit",
      redirect: "error",
      body: JSON.stringify(payload),
    });
    expect(() =>
      buildPayload(p, "explain", context, "", "guided", "assessment"),
    ).toThrow();
    await expect(
      requestGeneration(
        { ...p, endpoint: "https://example.org/chat" },
        payload,
      ),
    ).rejects.toThrow();
  });
});
import { sourcePassages } from "./ai";
describe("PDF passage page lookup", () => {
  it("assigns pages to passages despite the Page N header", () => {
    const pages = [
      { number: 1, text: "Alpha intro\n\nAlpha second paragraph" },
      { number: 2, text: "Beta only paragraph" },
    ];
    const text = pages.map((x) => `Page ${x.number}\n${x.text}`).join("\n\n");
    const base = demo();
    const src = structuredClone(base.sources[0]);
    src.revisions[0].text = text;
    src.revisions[0].extraction = {
      adapter: "pdfjs",
      version: "t",
      warnings: [],
      pages,
    };
    const found = retrieve({ ...base, sources: [src] }, "alpha beta").filter(
      (c) => c.id === src.id,
    );
    expect(found.map((c) => c.sourcePage)).toEqual([1, 1, 2]);
  });
  it("falls back to a containing page when the text was edited", () => {
    const pages = [
      { number: 1, text: "Alpha intro" },
      { number: 2, text: "Beta only paragraph" },
    ];
    expect(
      sourcePassages("Edited heading\n\nBeta only paragraph", pages).map(
        (p) => p.page,
      ),
    ).toEqual([undefined, 2]);
  });
});
describe("external approval gate", () => {
  const cfg = (policy: string) => ({
    ...configuration(blank()),
    policy: policy as never,
    providers: [external],
  });
  it("flags off-device routes under prefer-local and ask-external only", () => {
    expect(route(cfg("ask-external"), "explain", 10).needsApproval).toBe(true);
    expect(route(cfg("prefer-local"), "explain", 10).needsApproval).toBe(true);
    expect(route(cfg("balanced"), "explain", 10).needsApproval).toBe(false);
    expect(
      route({ ...cfg("ask-external"), providers: [p] }, "explain", 10)
        .needsApproval,
    ).toBe(false);
  });
});
describe("offline routing", () => {
  it("treats a loopback device provider as offline-capable", () => {
    const local = {
      ...p,
      capabilities: ["text" as const],
      endpoint: "http://localhost:11434/api/chat",
    };
    const cfg = { ...configuration(blank()), providers: [local] };
    expect(route(cfg, "explain", 10, false, false).provider.id).toBe(local.id);
    expect(() =>
      route(
        { ...cfg, providers: [{ ...external }] },
        "explain",
        10,
        false,
        false,
      ),
    ).toThrow();
  });
});
describe("draft handling helpers", () => {
  it("counts drafted cards dropped by reused sets", () => {
    const set = demo().sets[0];
    const card = {
      term: "T",
      definition: "D",
      explanation: "E",
      sourceId: s.id,
    };
    const act = {
      title: "A",
      kind: "number",
      prompt: "1+1",
      answer: "2",
      explanation: "sum",
      hint: "h",
      sourceId: s.id,
      tolerance: 0,
    };
    const body = JSON.stringify({
      title: "C",
      subject: "S",
      description: "d",
      objectives: [
        {
          title: "O",
          sourceId: s.id,
          reuseSetId: set.id,
          cards: [card, card],
          activity: act,
        },
      ],
    });
    const a = makeArtifact(
      p,
      "course",
      [
        ...context,
        { kind: "card" as const, id: set.id, title: set.title, text: "x" },
      ],
      "",
      body,
    );
    expect(discardedDraftCards(a)).toBe(2);
    expect(discardedDraftCards({ ...a, action: "explain" })).toBe(0);
  });
  it("keeps accepted status on edit", () => {
    expect(statusAfterEdit("accepted")).toBe("accepted");
    expect(statusAfterEdit("reviewed")).toBe("learner-edited");
  });
});
describe("request and response size limits", () => {
  it("measures requests in UTF-8 bytes against provider and gateway caps", () => {
    const gw = { ...external, contextChars: 1_000_000 };
    const multi = "é".repeat(130_000); // 130k chars, 260k bytes
    expect(utf8Bytes(multi)).toBe(260_000);
    expect(() => checkRequestSize(gw, multi)).toThrow(/256 KB/);
    expect(() =>
      checkRequestSize({ ...p, contextChars: 1000 }, "é".repeat(600)),
    ).toThrow(/context limit/);
    expect(checkRequestSize(gw, "ok")).toBe(2);
  });
  it("stops reading a response past the cap", async () => {
    let pulls = 0;
    const body = new ReadableStream({
      pull(c) {
        pulls++;
        c.enqueue(new Uint8Array(400));
      },
    });
    await expect(readCapped(new Response(body), 1000)).rejects.toThrow(/2 MB/);
    expect(pulls).toBeLessThan(10);
    await expect(readCapped(new Response("abc"), 1000)).resolves.toBe("abc");
  });
});

it("never routes a gateway as a device or LAN model, including restored providers", () => {
  for (const locality of ["device", "network"] as const) {
    const config = { ...configuration(blank()), providers: [{ ...external, locality }] };
    expect(() => route(config, "explain", 20)).toThrow(/No permitted/);
    expect(() => route({ ...config, policy: "best-available" }, "explain", 20)).toThrow(/No permitted/);
    expect(route({ ...config, providers: [...config.providers, p] }, "explain", 20).provider.id).toBe(p.id);
  }
});
