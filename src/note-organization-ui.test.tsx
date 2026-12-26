import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AIWorkspace from "./AIWorkspace";
import { blank } from "./model";
import { organizationContext } from "./note-organization";

describe("organization context disclosure", () => {
  it("shows complete saved note text read-only, matching prepared request context", () => {
    const w = blank();
    w.notes = [
      {
        id: "n",
        title: "Full note",
        body: "Full saved beginning\n\nUntruncated ending",
        created: 1,
        updated: 1,
        authorship: "learner",
        reviewed: true,
      },
    ];
    const seed = [
      {
        kind: "note" as const,
        id: "n",
        title: "Full note",
        text: "truncated search text",
      },
    ];
    const html = renderToStaticMarkup(
      <AIWorkspace
        w={w}
        change={() => {}}
        saveArtifact={() => {}}
        seed={seed}
        openSource={() => {}}
        openSet={() => {}}
        openCourse={() => {}}
        openQuestions={() => {}}
        openSettings={() => {}}
        withAI={(run) => run()}
      />,
    );
    expect(html).toContain("Complete saved context (read only)");
    expect(html).toMatch(/readOnly=""/i);
    expect(html).toContain(w.notes[0].body);
    expect(html).not.toContain("truncated search text");
    expect(html).not.toContain("Edit the passage below");
    expect(html).not.toContain("Use passages only");
    expect(organizationContext(w, seed)[0].text).toBe(w.notes[0].body);
  });
});
