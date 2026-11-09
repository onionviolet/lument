import { execFile } from "node:child_process";
import { open, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

const [flag, folder, ...extra] = process.argv.slice(2);
if (flag !== "--root" || !folder || extra.length) {
  console.error(
    "Usage: node scripts/lumen-mcp.mjs --root /absolute/path/to/linked/lesson/folder",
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

const response = (text, isError = false) => ({
  content: [{ type: "text", text }],
  isError,
});
const pathInput = z.object({ path: z.string().min(1).max(2048) }).strict();
const readOnly = { readOnlyHint: true, openWorldHint: false };

void serveStdio(() => {
  const server = new McpServer({ name: "lumen-reader", version: "0.1.0" });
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
  return server;
});
