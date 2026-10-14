import { describe, expect, it } from "vitest";
import { configuration, makeArtifact } from "./ai";
import { isPrivateIPv4, validateEndpoint } from "./ai-endpoint";
import { validProvider } from "./ai-validation";
import {
  answerRun,
  newItem,
  saveCollection,
  startRun,
  submitRun,
} from "./assessment";
import { demo } from "./demo";
import { createSession } from "./engine";
import { blank, defaults, type AIProvider } from "./model";
import { backup, merge, setExport, validate } from "./storage";

const provider: AIProvider = {
  id: "network-fixture",
  name: "Synthetic LAN provider",
  adapter: "ollama",
  endpoint: "http://10.0.0.5/api/chat",
  model: "fixture",
  locality: "network",
  capabilities: ["text"],
  enabled: true,
  permitted: true,
  contextChars: 24000,
  cost: 0,
  quality: 3,
  latency: 3,
};

describe("import/export trust", () => {
  it("merges content while preserving current preferences, providers, routes and memory", () => {
    const current = blank();
    current.preferences = { ...current.preferences, theme: "dark", goal: 23 };
    current.ai = {
      ...configuration(current),
      providers: [provider],
      routes: { explain: provider.id },
      memory: [{ id: "mine", text: "Synthetic private memory" }],
    };
    const incoming = demo();
    incoming.preferences.aiEnabled = true;
    incoming.ai = {
      ...configuration(incoming),
      style: "concise",
      providers: [{ ...provider, id: "incoming" }],
      memory: [{ id: "theirs", text: "Incoming fixture memory" }],
    };
    const before = structuredClone(current);
    const result = merge(current, validate(backup(incoming)));
    expect(result.preferences).toEqual(before.preferences);
    expect(result.ai).toEqual(before.ai);
    expect(result.sets).toEqual(incoming.sets);
    expect(current).toEqual(before);
    // Full backup validation itself still preserves the backed-up configuration.
    expect(validate(backup(incoming))).toEqual(incoming);
  });

  it("does not enable imported AI when the current workspace has no configuration", () => {
    const incoming = blank();
    incoming.preferences.aiEnabled = true;
    incoming.ai = configuration(incoming);
    const result = merge(blank(), incoming);
    expect(result.ai).toBeUndefined();
    expect(result.preferences).toEqual(blank().preferences);
  });

  it("exports only set content and study provenance, then validates and imports the JSON", () => {
    let w = demo();
    const set = w.sets[0],
      source = w.sources[0];
    const q = {
      ...newItem({
        id: source.id,
        revision: source.current,
        title: source.title,
        excerpt: source.revisions[0].text,
      }),
      prompt: "Which fixture?",
      options: [
        { id: "a", text: "First", rationale: "Synthetic answer" },
        { id: "b", text: "Second", rationale: "Synthetic distractor" },
      ],
      key: ["a"],
      explanation: "Synthetic explanation",
    };
    const collection = {
      id: "collection",
      title: "Private assessment fixture",
      items: [q],
      updated: 1,
    };
    w = saveCollection(w, collection);
    w = startRun(w, collection, "test", [q], 0, 1);
    const run = w.assessmentRuns![0];
    w = submitRun(answerRun(w, run.id, q.id, ["a"], 2), run.id, 3);
    w.questionDrafts = [
      {
        id: "draft",
        collectionId: collection.id,
        body: JSON.stringify(collection),
        updated: 4,
      },
    ];
    w.questionMarks = [
      {
        id: "mark",
        attemptId: w.questionAttempts![0].id,
        correct: false,
        note: "Synthetic mark",
        time: 4,
      },
    ];
    w.artifacts = [
      makeArtifact(
        provider,
        "explain",
        [],
        "Synthetic request",
        "Private artifact fixture",
      ),
    ];
    w.ai = {
      ...configuration(w),
      providers: [provider],
      memory: [{ id: "private", text: "Private memory fixture" }],
    };
    w.preferences = {
      ...w.preferences,
      theme: "dark",
      goal: 99,
      aiEnabled: true,
    };
    w.sessions = [
      createSession(w, [set.id], "Flashcards", defaults),
      createSession(
        w,
        w.sets.map((s) => s.id),
        "Flashcards",
        defaults,
      ),
      createSession(w, [w.sets[1].id], "Flashcards", defaults),
    ];
    w.reviews = w.sets.map((s) => ({
      cardId: s.cards[0].id,
      revision: 1,
      correct: 1,
      wrong: 0,
      known: 1,
      streak: 1,
      due: 2,
      last: 1,
      interval: 1,
    }));
    expect(validate(backup(w))).toEqual(w);
    const before = structuredClone(w);
    const exported = setExport(w, set);
    for (const key of [
      "questionCollections",
      "questionDrafts",
      "assessmentRuns",
      "questionAttempts",
      "questionMarks",
      "artifacts",
    ] as const)
      expect(exported[key] || [], key).toEqual([]);
    expect(exported.ai).toBeUndefined();
    expect(exported.preferences).toEqual(blank().preferences);
    expect(exported.sets).toEqual([set]);
    expect(exported.reviews).toEqual([w.reviews[0]]);
    expect(exported.sessions).toEqual([w.sessions[0]]);
    expect(exported.sources).toEqual([source]);
    for (const key of ["folders", "notes", "courses", "evidence"] as const)
      expect(exported[key], key).toEqual([]);
    const json = JSON.stringify(backup(exported));
    expect(json).not.toContain("Private memory fixture");
    expect(json).not.toContain("Private artifact fixture");
    expect(json).not.toContain("Private assessment fixture");
    const imported = validate(JSON.parse(json));
    expect(merge(blank(), imported)).toEqual(imported);
    expect(w).toEqual(before);
  });
});

describe("private IPv4 endpoints", () => {
  it.each(["10.evil.com", "192.168.attacker.net", "172.16.0.1.evil.com"])(
    "rejects hostname %s in runtime and backup validation",
    (hostname) => {
      const p = { ...provider, endpoint: `http://${hostname}/api/chat` };
      expect(isPrivateIPv4(hostname)).toBe(false);
      expect(() => validateEndpoint(p)).toThrow(/private IP/);
      expect(validProvider(p)).toBe(false);
    },
  );
  it.each(["10.0.0.5", "192.168.1.20", "172.31.255.255", "172.16.0.1"])(
    "accepts private literal %s in both validators",
    (hostname) => {
      const p = { ...provider, endpoint: `http://${hostname}/api/chat` };
      expect(isPrivateIPv4(hostname)).toBe(true);
      expect(validateEndpoint(p).hostname).toBe(hostname);
      expect(validProvider(p)).toBe(true);
    },
  );
  it.each([
    "10.0.0.256",
    "192.168.999.1",
    "172.16.0",
    "10.1.2.3.4",
    "10.0.-1.2",
    "10.0.1e2.3",
    "172.15.0.1",
    "172.32.0.1",
    "192.169.1.1",
    "8.8.8.8",
  ])("rejects malformed or public literal %s", (hostname) => {
    expect(isPrivateIPv4(hostname)).toBe(false);
  });
});

describe("explicit settings restore", () => {
  it("takes preferences and AI settings from the backup only when asked", () => {
    const current = blank();
    const incoming = {
      ...blank(),
      preferences: { ...blank().preferences, goal: 42 },
    };
    expect(merge(current, incoming).preferences.goal).toBe(
      current.preferences.goal,
    );
    expect(
      merge(current, incoming, { settings: true }).preferences.goal,
    ).toBe(42);
  });
});
