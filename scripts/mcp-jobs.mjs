import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, open, readFile, readdir, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const hash = (text) => createHash("sha256").update(text).digest("hex");
export const RECENT_BACKGROUND_JOBS = 100;
const maxRequestBytes = 16 * 1024 * 1024;
const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);

function stateDirectory() {
  if (process.env.LUMEN_MCP_JOB_DIR) return process.env.LUMEN_MCP_JOB_DIR;
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA || homedir(), "Lumen", "mcp-jobs");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Lumen", "mcp-jobs");
  return join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "lumen", "mcp-jobs");
}

async function optionalText(path) {
  try { return await readFile(path, "utf8"); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

// Publish only complete files. Concurrent MCP clients cannot replace the first payload for an ID.
async function publishOnce(path, body) {
  const temp = path + "." + randomUUID() + ".tmp";
  const handle = await open(temp, "wx", 0o600);
  try {
    try { await handle.writeFile(body); await handle.sync(); } finally { await handle.close(); }
    try { await link(temp, path); return true; }
    catch (error) { if (error.code !== "EEXIST") throw error; return false; }
  } finally { await rm(temp, { force: true }); }
}

export function backgroundJobs(scope, launch, directory = stateDirectory(), waitMs = 45_000) {
  if (typeof scope !== "string" || !scope || typeof launch !== "function" || !Number.isFinite(waitMs) || waitMs < 0)
    throw Error("Background jobs need a scope, launcher and nonnegative wait duration.");
  const root = join(resolve(directory), hash(scope));
  function files(jobId) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(jobId)) throw Error("Use a job ID of 1–80 letters, digits, underscores or hyphens.");
    const id = "bg-" + hash(JSON.stringify([scope, jobId])).slice(0, 60);
    const prefix = join(root, id);
    return { id, request: prefix + ".lumen-request.json", receipt: prefix + ".lumen-receipt.json", attempt: (index) => prefix + `.attempt-${index}.json` };
  }
  const recent = join(root, "recent-v1");
  const operations = new Set(["create-set", "update-set", "import-question-draft", "correct-question-draft", "import-backup"]);
  let configuration;
  try {
    const parsed = JSON.parse(scope);
    if (Array.isArray(parsed) && parsed.length === 2 && typeof parsed[0] === "string" && (parsed[1] === null || typeof parsed[1] === "string")) configuration = parsed;
  } catch { /* Generic queue callers still bind scope through the derived request ID. */ }
  function validateRequest(request, paths) {
    if (!request || Array.isArray(request) || request.version !== 1 || request.id !== paths.id || !operations.has(request.kind))
      throw Error("Invalid stored background request identity or operation for this MCP configuration.");
    if (configuration && ((Object.hasOwn(request, "courseId") && request.courseId !== configuration[1]) ||
        (configuration[1] && ["import-question-draft", "correct-question-draft"].includes(request.kind) && request.courseId !== configuration[1]) ||
        (request.kind === "correct-question-draft" && !configuration[1])))
      throw Error("Stored background request does not match this MCP course scope.");
    return request;
  }
  async function storedRequest(paths) {
    const info = await stat(paths.request).catch(error => {
      if (error.code === "ENOENT") throw Error("Unknown background job for this MCP configuration.");
      throw error;
    });
    if (!info.isFile() || info.size > maxRequestBytes) throw Error("Invalid stored background request size.");
    const body = await readFile(paths.request, "utf8");
    if (Buffer.byteLength(body) > maxRequestBytes) throw Error("Invalid stored background request size.");
    try { return validateRequest(JSON.parse(body), paths); }
    catch (error) { if (error instanceof SyntaxError) throw Error("Invalid stored background request JSON."); throw error; }
  }
  async function recentNames() {
    return (await readdir(recent).catch(error => { if (error.code === "ENOENT") return []; throw error; }))
      .filter(name => /^[0-9]{13}-bg-[a-f0-9]{60}\.json$/.test(name)).sort().reverse();
  }
  async function recentEntries() {
    const names = await recentNames();
    const entries = [];
    for (const name of names) {
      const text = await optionalText(join(recent, name));
      if (!text || Buffer.byteLength(text) > 1024) continue;
      try {
        const entry = JSON.parse(text);
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(entry.jobId) || !operations.has(entry.operation) || !Number.isSafeInteger(entry.recordedAt) || !name.endsWith(files(entry.jobId).id + ".json")) continue;
        entries.push({ ...entry, name });
      } catch { /* An invalid discovery record is not a job payload. */ }
    }
    return entries.sort((a, b) => b.name.localeCompare(a.name));
  }
  async function recordRecent(jobId, kind) {
    if (!operations.has(kind)) return;
    await mkdir(recent, { recursive: true, mode: 0o700 });
    let names = await recentNames();
    const suffix = files(jobId).id + ".json";
    if (!names.some(name => name.endsWith(suffix))) {
      const recordedAt = Date.now();
      await publishOnce(join(recent, `${recordedAt}-${suffix}`), JSON.stringify({ jobId, operation: kind, recordedAt }));
      names = await recentNames();
    }
    const seen = new Set();
    for (const name of names) {
      const identity = name.slice(14);
      if (seen.has(identity) || seen.size >= RECENT_BACKGROUND_JOBS) await rm(join(recent, name), { force: true });
      else seen.add(identity);
    }
  }

  async function list({ limit = 20, cursor } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw Error("Choose a background job limit from 1 to 50.");
    let entries;
    if (cursor !== undefined) {
      try {
        if (typeof cursor !== "string" || cursor.length > 65536) throw Error();
        const saved = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
        if (saved.scope !== hash(scope) || !Array.isArray(saved.entries) || saved.entries.length > RECENT_BACKGROUND_JOBS ||
            saved.entries.some(entry => !entry || !/^[A-Za-z0-9_-]{1,80}$/.test(entry.jobId) || !operations.has(entry.operation) || !Number.isSafeInteger(entry.recordedAt))) throw Error();
        entries = saved.entries.map(({ jobId, operation, recordedAt }) => ({ jobId, operation, recordedAt }));
      } catch { throw Error("Invalid background job cursor for this MCP configuration."); }
    } else {
      const seen = new Set();
      entries = (await recentEntries()).filter(entry => { if (seen.has(entry.jobId)) return false; seen.add(entry.jobId); return true; })
        .slice(0, RECENT_BACKGROUND_JOBS).map(({ jobId, operation, recordedAt }) => ({ jobId, operation, recordedAt }));
    }
    // Cursor snapshots retain only small identities, so new arrivals or index
    // eviction cannot shift the remaining pages. Status is refreshed per page.
    const jobs = await Promise.all(entries.slice(0, limit).map(async entry => ({ ...entry, status: (await status(entry.jobId)).status })));
    const rest = entries.slice(limit);
    return { jobs, ...(rest.length ? { nextCursor: Buffer.from(JSON.stringify({ scope: hash(scope), entries: rest })).toString("base64url") } : {}),
      retainedLimit: RECENT_BACKGROUND_JOBS };
  }
  async function inspect(jobId) {
    const paths = files(jobId);
    const info = await stat(paths.request).catch(error => {
      if (error.code === "ENOENT") throw Error("Unknown background job for this MCP configuration.");
      throw error;
    });
    const saved = await optionalText(paths.receipt);
    if (saved !== undefined) {
      const receipt = JSON.parse(saved);
      if (receipt.id !== paths.id || typeof receipt.ok !== "boolean") throw Error("Unexpected background job receipt.");
      return { result: { jobId, status: receipt.ok ? "completed" : "failed", receipt } };
    }
    // Claims are consecutive and immutable. Poll only this job, even if the
    // folder holds years of other requests and receipts.
    let index = -1, attempt;
    for (;;) {
      const claim = await optionalText(paths.attempt(index + 1));
      if (claim === undefined) break;
      index++;
      attempt = JSON.parse(claim);
    }
    const reason = index < 0 ? await optionalText(join(root, paths.id + ".dispatch-error")) : await optionalText(paths.attempt(index) + ".error");
    const queuedAt = attempt?.queuedAt ?? info.mtimeMs;
    if (!Number.isFinite(queuedAt) || (attempt && (attempt.id !== paths.id || attempt.index !== index)))
      throw Error("Unexpected background dispatch record.");
    if (reason || Date.now() - queuedAt >= waitMs) {
      return { index, result: { jobId, status: "unconfirmed", message: `${reason || "No desktop receipt yet."} To retry explicitly, call retry_background_job with ${JSON.stringify({ jobId })}.` } };
    }
    return { index, result: { jobId, status: "queued" } };
  }
  async function status(jobId) {
    return (await inspect(jobId)).result;
  }
  async function dispatch(jobId, paths, index) {
    // Immutable claims avoid stale-lock deletion races: all concurrent retries
    // observing one expired attempt compete for the same next attempt number.
    const claim = paths.attempt(index);
    if (!await publishOnce(claim, JSON.stringify({ id: paths.id, index, queuedAt: Date.now() }))) return status(jobId);
    const current = await status(jobId);
    if (current.status === "completed" || current.status === "failed") return current;
    try { await launch("request-background", paths.request); }
    catch (error) { await publishOnce(claim + ".error", String(error.message || error)); }
    return status(jobId);
  }
  async function resume(jobId, paths, initial = false) {
    const previous = await inspect(jobId);
    if (previous.result.status === "completed" || previous.result.status === "failed" || (!initial && previous.result.status !== "unconfirmed")) return previous.result;
    return dispatch(jobId, paths, initial ? 0 : previous.index + 1);
  }
  async function retry(jobId) {
    const paths = files(jobId);
    const previous = await inspect(jobId);
    if (previous.result.status === "completed" || previous.result.status === "failed") return previous.result;
    const request = await storedRequest(paths);
    await recordRecent(jobId, request.kind);
    return resume(jobId, paths);
  }
  async function enqueue(jobId, kind, fields) {
    const paths = files(jobId);
    if (typeof kind !== "string" || !kind || !fields || typeof fields !== "object" || Array.isArray(fields) ||
        ["id", "version", "kind"].some((key) => Object.hasOwn(fields, key)))
      throw Error("Send a request kind and payload without envelope fields.");
    const request = validateRequest({ version: 1, id: paths.id, kind, ...fields }, paths);
    const body = canonical(request);
    if (Buffer.byteLength(body) > maxRequestBytes) throw Error("Background request exceeds 16 MiB.");
    await mkdir(root, { recursive: true, mode: 0o700 });
    const initial = await publishOnce(paths.request, body);
    if (!initial && canonical(await storedRequest(paths)) !== body) throw Error("This job ID already belongs to different content.");
    await recordRecent(jobId, kind);
    return resume(jobId, paths, initial);
  }
  return { enqueue, retry, status, list };
}
