import { describe, expect, it } from "vitest";
import { blank, type AIArtifact, type AIProvider } from "./model";
import { acceptArtifact, buildPayload, makeArtifact } from "./ai";
import {
  organizationContext,
  parseNoteOrganization,
} from "./note-organization";
import { backup, validate } from "./storage";

const provider: AIProvider = {
  id: "fixture",
  name: "Fixture",
  model: "fixture",
  adapter: "ollama",
  locality: "device",
  endpoint: "http://127.0.0.1:11434/api/chat",
  capabilities: ["text", "structured"],
  enabled: true,
  permitted: true,
  contextChars: 100000,
  cost: 0,
  quality: 1,
  latency: 1,
};
function fixture() {
  const w = blank();
  w.notes = [
    {
      id: "n",
      title: "Original",
      body: "Verbatim original\n\n#existing",
      created: 1,
      updated: 1,
      authorship: "learner",
      reviewed: false,
      history: [{ at: 0, title: "Earlier", body: "Earlier text" }],
    },
  ];
  w.courses = [
    {
      id: "c",
      title: "Course",
      description: "A course",
      subject: "Test",
      objectives: [],
    },
  ];
  const context = organizationContext(w, [
    { kind: "note", id: "n", title: "truncated", text: "truncated" },
    { kind: "course", id: "c", title: "Course", text: "A course" },
  ]);
  const a: AIArtifact = {
    ...makeArtifact(
      provider,
      "organize-notes",
      context,
      "Organize",
      JSON.stringify({
        proposals: [
          {
            noteId: "n",
            courseIds: ["c"],
            tags: ["topic/subtopic"],
            reason: "Related topic",
          },
        ],
      }),
    ),
    status: "reviewed",
  };
  w.artifacts = [a];
  return { w, a };
}

describe("reviewed note organization", () => {
  it("freezes full selected text for preview instead of retrieval truncation", () => {
    const { w, a } = fixture();
    expect(a.context[0].text).toBe(w.notes[0].body);
    const payload = buildPayload(
      provider,
      a.action,
      a.context,
      a.request,
      "guided",
    );
    expect(payload.format).toBe("json");
    expect(payload.messages[1].content).toContain("Verbatim original");
  });
  it("adds links and tags in place, preserving identity, provenance and history", () => {
    const { w, a } = fixture();
    const next = acceptArtifact(w, a);
    expect(next.notes).toHaveLength(1);
    expect(next.notes[0].id).toBe("n");
    expect(next.notes[0].body).toContain(w.notes[0].body);
    expect(next.notes[0].body).toContain("#topic/subtopic");
    expect(next.notes[0].body).toContain("#course=c");
    expect(next.notes[0].authorship).toBe("learner");
    expect(next.notes[0].history).toHaveLength(2);
    expect(next.artifacts?.[0].context).toEqual(a.context);
    expect(next.artifacts?.[0].targetIds).toEqual(["n"]);
    expect(w.notes[0].body).toBe("Verbatim original\n\n#existing");
  });
  it("refuses stale replay even when caller retains the reviewed old artifact", () => {
    const { w, a } = fixture();
    expect(() => acceptArtifact(acceptArtifact(w, a), a)).toThrow(/already/);
  });
  it("refuses changed or deleted notes and changed courses atomically", () => {
    const { w, a } = fixture();
    expect(() =>
      acceptArtifact({ ...w, notes: [{ ...w.notes[0], body: "new edit" }] }, a),
    ).toThrow(/changed/);
    expect(() => acceptArtifact({ ...w, notes: [] }, a)).toThrow(/no longer/);
    expect(() =>
      acceptArtifact(
        { ...w, courses: [{ ...w.courses[0], title: "Renamed" }] },
        a,
      ),
    ).toThrow(/changed/);
    expect(w.notes[0].history).toHaveLength(1);
  });
  it("requires review of the current durable draft", () => {
    const { w, a } = fixture();
    expect(() => acceptArtifact(w, { ...a, status: "generated" })).toThrow(
      /Review/,
    );
    expect(() =>
      acceptArtifact({ ...w, artifacts: [{ ...a, body: "{}" }] }, a),
    ).toThrow(/Review/);
  });
  it("refuses unselected IDs, duplicate note proposals and executable fields", () => {
    const { a } = fixture();
    const bad = [
      {
        proposals: [{ noteId: "other", courseIds: [], tags: [], reason: "x" }],
      },
      {
        proposals: [
          { noteId: "n", courseIds: ["other"], tags: [], reason: "x" },
        ],
      },
      {
        proposals: Array(2).fill({
          noteId: "n",
          courseIds: [],
          tags: [],
          reason: "x",
        }),
      },
      {
        proposals: [
          { noteId: "n", courseIds: [], tags: ["<script>"], reason: "x" },
        ],
      },
      {
        proposals: [
          {
            noteId: "n",
            courseIds: [],
            tags: [],
            reason: "x",
            body: "rewrite",
          },
        ],
      },
    ];
    for (const value of bad)
      expect(() =>
        parseNoteOrganization({ ...a, body: JSON.stringify(value) }),
      ).toThrow();
  });
  it("does not duplicate existing links or tags across independently reviewed drafts", () => {
    const { w, a } = fixture();
    const once = acceptArtifact(w, a);
    const again: AIArtifact = {
      ...a,
      id: "second",
      context: organizationContext(once, a.context),
    };
    const twice = acceptArtifact(
      { ...once, artifacts: [...once.artifacts!, again] },
      again,
    );
    expect(twice.notes[0]).toEqual(once.notes[0]);
  });
  it("retains reviewed organizer context and receipt through portable backup", () => {
    const { w, a } = fixture();
    const accepted = acceptArtifact(w, a);
    expect(validate(backup(accepted)).artifacts).toEqual(accepted.artifacts);
  });
});
