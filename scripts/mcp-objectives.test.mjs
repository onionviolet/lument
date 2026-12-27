import { expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const completed = { ok: true, kind: "set-created", title: "Synthetic finished set", setId: "set-1" };
const captured = vi.hoisted(() => ({ tools: new Map(), requests: [], queued: [], retries: [] }));
vi.mock("./mcp-jobs.mjs", () => ({ backgroundJobs: () => ({ enqueue: async (id, kind, payload) => {
  captured.queued.push({ id, kind, payload }); return { jobId: id, status: "queued" };
}, status: async jobId => ({ jobId, status: "completed", receipt: completed }),
retry: async (jobId) => {
  captured.retries.push(jobId); return { jobId, status: "queued" }; } }) }));
vi.mock("@modelcontextprotocol/server", () => ({ McpServer: class {
  registerTool(name, config, handler) { captured.tools.set(name, { config, handler }); }
} }));
vi.mock("@modelcontextprotocol/server/stdio", () => ({ serveStdio: (factory) => factory() }));
vi.mock("./lumen-launch.mjs", () => ({ launchLumen: async (action, file) => {
  const request = JSON.parse(await readFile(file, "utf8"));
  captured.requests.push({ action, request });
  const receipt = { ok: true, kind: "course-objectives", courseId: request.courseId, objectives: [] };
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
    captured.requests.length = 0;
    await writeFile(join(root, "example.md"), "Synthetic allowed source");
    expect((await lesson.handler({ path: "example.md" })).content[0].text).toBe("Synthetic allowed source");
    for (const [name, data, message] of [
      ["read_lesson", { path: "gone.md" }, "Couldn’t read that lesson within the configured folder."],
      ["read_lesson", { path: "../outside.md" }, "Couldn’t read that lesson within the configured folder."],
      ["list_lessons", { directory: "gone" }, "Couldn’t list that directory within the configured lesson folder."],
      ["set_from_lesson", { path: "gone.md" }, "Couldn’t send that lesson to Lumen. Check the path and the desktop app installation."],
    ]) expect(await captured.tools.get(name).handler(data)).toEqual({ isError: true, content: [{ type: "text", text: message }] });
    // Reading a lesson and looking up a job never ask the desktop for permission.
    expect(captured.requests).toHaveLength(0);
    expect(JSON.stringify(await captured.tools.get("get_background_job").handler({ jobId: "known-id" }))).toContain(completed.title);
    expect(captured.requests).toHaveLength(0);
    const controller = new AbortController();
    controller.abort();
    expect((await lesson.handler({ path: "example.md" }, { signal: controller.signal })).isError).toBe(true);
    expect((await tool.handler(fields, { signal: controller.signal })).isError).toBe(true);
    expect(captured.requests).toHaveLength(0);
    captured.tools.clear();
    vi.resetModules();
    process.argv = [previous[0], "lumen-mcp.mjs", "--root", root];
    await import("./lumen-mcp.mjs");
    expect(captured.tools.has("list_course_objectives")).toBe(false);
    expect(captured.tools.has("list_course_question_drafts")).toBe(false);
    expect(captured.tools.has("read_course_question_draft")).toBe(false);
    expect(captured.tools.has("queue_question_draft_correction")).toBe(false);
  } finally {
    process.argv = previous;
    await rm(root, { recursive: true, force: true });
  }
});
