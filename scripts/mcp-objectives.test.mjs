import { expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const completed = { ok: true, kind: "set-created", title: "Synthetic private title", setId: "moved-set" };
const captured = vi.hoisted(() => ({ tools: new Map(), requests: [], queued: [], retries: [], denied: false }));
vi.mock("./mcp-jobs.mjs", () => ({ backgroundJobs: () => ({ list: async () => ({ jobs: [{jobId: "known-id"}] }), enqueue: async (id, kind, payload) => {
  captured.queued.push({ id, kind, payload }); return { jobId: id, status: "queued" };
}, status: async jobId => ({ jobId, status: "completed", receipt: completed }),
retry: async (jobId) => {
  if (jobId === "completed-id") return { jobId, status: "completed", receipt: completed };
  captured.retries.push(jobId); return { jobId, status: "queued" }; } }) }));
vi.mock("@modelcontextprotocol/server", () => ({ McpServer: class {
  registerTool(name, config, handler) { captured.tools.set(name, { config, handler }); }
} }));
vi.mock("@modelcontextprotocol/server/stdio", () => ({ serveStdio: (factory) => factory() }));
vi.mock("./lumen-launch.mjs", () => ({ launchLumen: async (action, file) => {
  const request = JSON.parse(await readFile(file, "utf8"));
  captured.requests.push({ action, request });
  const receipt = request.kind === "check-agent-access"
    ? captured.denied ? { ok: false, error: "AI help is turned off by the course policy." } : { ok: true, kind: "agent-access" }
    : { ok: true, kind: "course-objectives", courseId: request.courseId, objectives: [] };
  await writeFile(file.replace(".lumen-request.json", ".lumen-receipt.json"), JSON.stringify(receipt));
} }));

test("registers bounded objective metadata only for a configured course and forwards it as a hidden read", async () => {
  const root = await mkdtemp(join(tmpdir(), "lumen-objective-tool-test-"));
  const previous = process.argv;
  try {
    process.argv = [previous[0], "lumen-mcp.mjs", "--root", root, "--course-id", "synthetic-course"];
    await import("./lumen-mcp.mjs");
    const tool = captured.tools.get("list_course_objectives");
    expect(tool).toBeDefined();
    const retry = captured.tools.get("retry_background_job");
    expect(retry.config.annotations.readOnlyHint).toBe(false);
    expect(retry.config.inputSchema.safeParse({ jobId: "known-id", courseId: "other" }).success).toBe(false);
    await retry.handler(retry.config.inputSchema.parse({ jobId: "known-id" }));
    expect(captured.retries).toEqual(["known-id"]);
    expect(captured.requests.pop().request).toMatchObject({ kind: "check-agent-access", courseId: "synthetic-course" });
    expect(tool.config.annotations.readOnlyHint).toBe(true);
    for (const invalid of [{ limit: 51 }, { offset: -1 }, { courseId: "other" }]) expect(tool.config.inputSchema.safeParse(invalid).success).toBe(false);
    const fields = tool.config.inputSchema.parse({ offset: 1, limit: 2 });
    const response = await tool.handler(fields);
    expect(JSON.parse(response.content[0].text)).toMatchObject({ ok: true, kind: "course-objectives", courseId: "synthetic-course" });
    expect(captured.requests).toHaveLength(1);
    expect(captured.requests[0]).toMatchObject({ action: "request-background", request: { kind: "list-course-objectives", courseId: "synthetic-course", offset: 1, limit: 2 } });
    for (const name of ["list_course_question_drafts", "read_course_question_draft", "queue_question_draft_correction"]) expect(captured.tools.has(name)).toBe(true);
    const read = captured.tools.get("read_course_question_draft");
    expect(read.config.annotations.readOnlyHint).toBe(true);
    await read.handler(read.config.inputSchema.parse({ draftId: "synthetic-draft", itemId: "synthetic-item" }));
    expect(captured.requests[1]).toMatchObject({ action: "request-background", request: { kind: "read-course-question-draft", courseId: "synthetic-course", draftId: "synthetic-draft", itemId: "synthetic-item" } });
    const correction = captured.tools.get("queue_question_draft_correction");
    const input = { requestId: "synthetic-correction", draftId: "synthetic-draft", itemId: "synthetic-item", expectedQuestion: { id: "synthetic-item" }, question: { id: "synthetic-item", prompt: "Synthetic corrected" } };
    expect(correction.config.inputSchema.safeParse({ ...input, courseId: "other" }).success).toBe(false);
    await correction.handler(correction.config.inputSchema.parse(input));
    expect(captured.queued).toEqual([{ id: input.requestId, kind: "correct-question-draft", payload: { draftId: input.draftId, itemId: input.itemId, expectedQuestion: input.expectedQuestion, question: input.question, courseId: "synthetic-course" } }]);
    const lesson = captured.tools.get("read_lesson");
    await writeFile(join(root, "example.md"), "Synthetic allowed source");
    expect((await lesson.handler({ path: "example.md" })).content[0].text).toBe("Synthetic allowed source");
    captured.denied = true;
    for (const [name, data] of [
      ["retry_background_job", { jobId: "known-id" }], ["get_background_job", { jobId: "known-id" }],
      ["list_background_jobs", {}], ["queue_question_draft_correction", input],
      ["queue_set_change", { requestId: "one", operation: "create", title: "a", cards: [{}] }],
    ]) {
      const denied = await captured.tools.get(name).handler(data);
      expect(denied.isError).toBe(true);
      expect(denied.content[0].text).toContain("course policy");
    }
    expect(captured.queued).toHaveLength(1);
    expect(captured.retries).toEqual(["known-id"]);
    const refused = await lesson.handler({ path: "example.md" });
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("course policy");
    captured.denied = false;
    const controller = new AbortController();
    controller.abort();
    const requestsBefore = captured.requests.length;
    expect((await lesson.handler({ path: "example.md" }, { signal: controller.signal })).isError).toBe(true);
    expect(captured.requests).toHaveLength(requestsBefore);
    captured.tools.clear();
    vi.resetModules();
    process.argv = [previous[0], "lumen-mcp.mjs", "--root", root];
    await import("./lumen-mcp.mjs");
    expect(captured.tools.has("list_course_objectives")).toBe(false);
    expect(captured.tools.has("list_course_question_drafts")).toBe(false);
    expect(captured.tools.has("read_course_question_draft")).toBe(false);
    expect(captured.tools.has("queue_question_draft_correction")).toBe(false);
    for (const name of ["get_background_job", "retry_background_job"]) {
      const tool = captured.tools.get(name);
      captured.denied = true;
      const blocked = await tool.handler({ jobId: "completed-id" });
      expect(blocked.isError).toBe(true);
      expect(JSON.stringify(blocked)).not.toContain(completed.title);
      const read = captured.requests.pop().request;
      expect(read).toMatchObject({ kind: "check-agent-access", jobRefs: { setId: "moved-set" } });
      expect(JSON.stringify(read)).not.toContain(completed.title);
      captured.denied = false;
      expect(JSON.stringify(await tool.handler({ jobId: "completed-id" }))).toContain(completed.title);
    }
  } finally {
    process.argv = previous;
    await rm(root, { recursive: true, force: true });
  }
});
