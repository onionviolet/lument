import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

const [flag, folder, courseFlag, courseId, ...extra] = process.argv.slice(2);
if (flag !== "--root" || !folder || extra.length ||
    (courseFlag !== undefined && (courseFlag !== "--course-id" || !courseId))) {
  console.error(
    "Usage: node scripts/lumen-mcp.mjs --root /absolute/path/to/linked/lesson/folder [--course-id COURSE_ID]",
  );
  process.exit(2);
}

const root = await realpath(folder);
if (!(await stat(root)).isDirectory())
  throw new Error("The configured root must be a directory.");
const launcher = fileURLToPath(new URL("./lumen", import.meta.url));
const run = promisify(execFile);
const textLimit = 1024 * 1024;
const markdown = /\.(md|markdown)$/i;
const supportedLesson = (name) =>
  markdown.test(name) || name.endsWith(".pinyin.json");

async function insideRoot(path) {
  if (
    isAbsolute(path) ||
    path.split(/[\\/]/).some((part) => part.startsWith("."))
  )
    throw new Error(
      "Use a visible path relative to the configured lesson folder.",
    );
  const resolved = await realpath(resolve(root, path));
  const scoped = relative(root, resolved);
  if (
    isAbsolute(scoped) ||
    scoped === ".." ||
    scoped.startsWith(".." + sep) ||
    scoped.split(sep).some((part) => part.startsWith("."))
  )
    throw new Error("The requested path is outside the visible lesson folder.");
  return resolved;
}

// Writes a request file, asks the launcher to forward it, and waits for the receipt
// the desktop app writes beside it. A timeout is reported as unconfirmed, never as success.
const receiptWaitMs = Number(process.env.LUMEN_RECEIPT_WAIT_MS) || 45000;
async function desktopRequest(kind, fields) {
  const dir = await mkdtemp(join(tmpdir(), "lumen-request-"));
  const id = randomUUID();
  const file = join(dir, `${id}.lumen-request.json`);
  const receipt = join(dir, `${id}.lumen-receipt.json`);
  try {
    await writeFile(file, JSON.stringify({ version: 1, id, kind, ...fields }), {
      mode: 0o600,
    });
    await run(launcher, ["request", file], { timeout: 15000 });
    const deadline = Date.now() + receiptWaitMs;
    while (Date.now() < deadline) {
      try {
        return JSON.parse(await readFile(receipt, "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT" && !(error instanceof SyntaxError))
          throw error;
      }
      await delay(200);
    }
    return { ok: false, unconfirmed: true };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function receiptResponse(receipt) {
  if (receipt.unconfirmed)
    return response(
      `Sent to Lumen, but no receipt arrived within ${Math.round(receiptWaitMs / 1000)} s. For PDF intake, check get_reading_receipt with the same request ID. For set creation, check list_sets before retrying.`,
      true,
    );
  if (!receipt.ok)
    return response(`Lumen returned an error. ${receipt.error}`, true);
  return response(JSON.stringify(receipt));
}

const response = (text, isError = false) => ({
  content: [{ type: "text", text }],
  isError,
});
const pathInput = z.object({ path: z.string().min(1).max(2048) }).strict();
const readOnly = { readOnlyHint: true, openWorldHint: false };

void serveStdio(() => {
  const server = new McpServer({ name: "lumen-reader", version: "0.2.0" });
  server.registerTool(
    "list_lessons",
    {
      description:
        "List up to 500 visible folders and supported lessons in one directory under the configured Lumen lesson folder.",
      inputSchema: z
        .object({ directory: z.string().max(2048).default("") })
        .strict(),
      annotations: readOnly,
    },
    async ({ directory }) => {
      try {
        const dir = await insideRoot(directory);
        const entries = (await readdir(dir, { withFileTypes: true }))
          .filter(
            (entry) =>
              !entry.name.startsWith(".") &&
              (entry.isDirectory() ||
                (entry.isFile() && supportedLesson(entry.name))),
          )
          .sort((a, b) => a.name.localeCompare(b.name));
        return response(
          JSON.stringify({
            entries: entries.slice(0, 500).map((entry) => ({
              path: relative(root, resolve(dir, entry.name)),
              kind: entry.isDirectory() ? "folder" : "lesson",
            })),
            truncated: entries.length > 500,
          }),
        );
      } catch {
        return response(
          "Couldn’t list that directory within the configured lesson folder.",
          true,
        );
      }
    },
  );
  server.registerTool(
    "read_lesson",
    {
      description:
        "Read an existing Markdown lesson within the configured folder, up to 1 MiB.",
      inputSchema: pathInput,
      annotations: readOnly,
    },
    async ({ path }) => {
      try {
        const file = await insideRoot(path);
        if (!markdown.test(file) || !(await stat(file)).isFile())
          return response("Choose a Markdown lesson.", true);
        const handle = await open(file, "r");
        try {
          const contents = Buffer.alloc(textLimit + 1);
          let length = 0;
          while (length < contents.length) {
            const { bytesRead } = await handle.read(
              contents,
              length,
              contents.length - length,
              length,
            );
            if (!bytesRead) break;
            length += bytesRead;
          }
          if (length > textLimit)
            return response("This lesson exceeds 1 MiB.", true);
          return response(contents.toString("utf8", 0, length));
        } finally {
          await handle.close();
        }
      } catch {
        return response(
          "Couldn’t read that lesson within the configured folder.",
          true,
        );
      }
    },
  );
  server.registerTool(
    "open_lesson",
    {
      description:
        "Ask the local Lumen desktop app to show an existing lesson. The configured root must already be linked in Lumen.",
      inputSchema: pathInput,
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ path }) => {
      try {
        const file = await insideRoot(path);
        if (!supportedLesson(file) || !(await stat(file)).isFile())
          return response("Choose a Markdown lesson or pinyin book.", true);
        await run(launcher, ["open", file], { timeout: 5000 });
        return response("Sent the open request to Lumen.");
      } catch {
        return response(
          "Couldn’t send that lesson to Lumen. Check the path and the desktop app installation.",
          true,
        );
      }
    },
  );
  const card = z
    .object({
      term: z.string().min(1).max(20000),
      definition: z.string().min(1).max(20000),
      alternatives: z.array(z.string().max(20000)).max(50).optional(),
    })
    .strict();
  server.registerTool(
    "create_study_set",
    {
      description:
        "Create a new study set in the local Lumen desktop app. Lumen validates every card first and refuses the whole set if any card lacks a term or definition. Returns the new set ID and the card count read back from storage.",
      inputSchema: z
        .object({
          title: z.string().min(1).max(200),
          description: z.string().max(5000).default(""),
          cards: z.array(card).min(1).max(20000),
        })
        .strict(),
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, description, cards }) => {
      try {
        return receiptResponse(
          await desktopRequest("create-set", { set: { title, description, cards } }),
        );
      } catch {
        return response(
          "Couldn’t send the set to Lumen. Check the desktop app installation.",
          true,
        );
      }
    },
  );
  server.registerTool(
    "list_sets",
    {
      description:
        "List the study sets in the local Lumen desktop app: ID, title, card count, last update, and archived and demo flags.",
      inputSchema: z.object({}).strict(),
      annotations: readOnly,
    },
    async () => {
      try {
        return receiptResponse(await desktopRequest("list-sets", {}));
      } catch {
        return response("Couldn’t ask Lumen for its sets.", true);
      }
    },
  );
  server.registerTool(
    "set_from_lesson",
    {
      description:
        "Create a study set from the `## Terms` section (term | definition | alias rows) of a Markdown lesson in the configured folder, which must be the folder linked in Lumen. Aliases become accepted alternative answers. The title defaults to the lesson's first heading.",
      inputSchema: z
        .object({
          path: z.string().min(1).max(2048),
          title: z.string().min(1).max(200).optional(),
          description: z.string().max(5000).optional(),
        })
        .strict(),
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ path, title, description }) => {
      try {
        const file = await insideRoot(path);
        if (!markdown.test(file) || !(await stat(file)).isFile())
          return response("Choose a Markdown lesson.", true);
        return receiptResponse(
          await desktopRequest("lesson-set", { path: file, title, description }),
        );
      } catch {
        return response(
          "Couldn’t send that lesson to Lumen. Check the path and the desktop app installation.",
          true,
        );
      }
    },
  );
  if (courseId) {
    const requestId = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    const assignment = z.object({
      date, topic: z.string().trim().min(1).max(200),
      title: z.string().trim().min(1).max(300),
      pdfPages: z.string().trim().min(1).max(200),
      scope: z.string().trim().max(1000).default(""),
    }).strict();
    const mutate = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
    const request = async (kind, fields) => {
      try {
        return receiptResponse(await desktopRequest(kind, { ...fields, courseId }));
      } catch (error) {
        return response(error.message, true);
      }
    };
    server.registerTool("list_readings", {
      description: "List saved reading assignments in the configured Lumen course, optionally for one class date. Returns assignment, source, revision and PDF page locators.",
      inputSchema: z.object({ date: date.optional() }).strict(),
      annotations: readOnly,
    }, async (fields) => request("list-readings", fields));
    server.registerTool("open_reading", {
      description: "Open a saved reading assignment at its first assigned page or a specified PDF page within its scope.",
      inputSchema: z.object({ assignmentId: z.string().min(1).max(8192), page: z.number().int().positive().optional() }).strict(),
      annotations: mutate,
    }, async (fields) => request("open-reading", fields));
    server.registerTool("queue_reading_pdf", {
      description: "Queue a PDF under the configured root for learner review. Supply one or more dated assignments with PDF page numbers and an optional printed-page scope. Reuse the same caller-generated request ID for retries.",
      inputSchema: z.object({ path: z.string().min(1).max(2048), requestId, assignments: z.array(assignment).min(1).max(20) }).strict(),
      annotations: mutate,
    }, async ({ path, ...fields }) => {
      try {
        const file = await insideRoot(path);
        const handle = await open(file, "r");
        try {
          const maxPdf = 10 * 1024 * 1024;
          const info = await handle.stat();
          if (!/\.pdf$/i.test(file) || !info.isFile() || !info.size || info.size > maxPdf)
            return response("Choose a PDF up to 10 MiB within the configured folder.", true);
          const bytes = Buffer.alloc(info.size);
          let offset = 0;
          while (offset < bytes.length) {
            const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
            if (!bytesRead) throw new Error("The PDF changed while it was being read.");
            offset += bytesRead;
          }
          const latest = await handle.stat();
          if (latest.size !== info.size || latest.mtimeMs !== info.mtimeMs)
            throw new Error("The PDF changed while it was being read.");
          return await request("queue-reading-pdf", { ...fields, name: file.split(sep).at(-1), pdf: bytes.toString("base64") });
        } finally { await handle.close(); }
      } catch (error) {
        return response(error.message, true);
      }
    });
    server.registerTool("get_reading_receipt", {
      description: "Check whether a PDF request is pending review, saved, declined or unknown by its caller-generated ID.",
      inputSchema: z.object({ requestId }).strict(),
      annotations: readOnly,
    }, async (fields) => request("reading-receipt", fields));
  }
  return server;
});
