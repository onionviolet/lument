import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

// Keep in sync with GATEWAY_REQUEST_BYTES in src/ai.ts (UTF-8 bytes).
const REQUEST_BYTES = 256000;
// One explicitly configured upstream. Credentials never enter browser data or logs.
export function createGateway({
  upstream,
  key,
  model,
  origin = "http://127.0.0.1:5173",
  fetcher = fetch,
}) {
  const target = new URL(upstream);
  if (
    target.protocol !== "https:" ||
    target.username ||
    target.password ||
    target.search ||
    target.hash
  )
    throw new Error(
      "Configure an HTTPS chat-completions URL without embedded credentials.",
    );
  if (!key || !model)
    throw new Error(
      "Set LUMEN_AI_KEY and LUMEN_AI_MODEL in the server environment.",
    );
  return createServer(async (req, res) => {
    const allowed = req.headers.origin === origin;
    if (allowed) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    const send = (code, value) => {
      res.writeHead(code);
      res.end(JSON.stringify(value));
    };
    if (!allowed || req.url !== "/api/chat")
      return send(403, { error: "Request is not permitted." });
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.writeHead(204);
      return res.end();
    }
    if (
      req.method !== "POST" ||
      req.headers["content-type"]?.split(";")[0] !== "application/json"
    )
      return send(405, { error: "Use JSON POST." });
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length; // Buffer length is UTF-8 bytes
        if (size > REQUEST_BYTES)
          return send(413, { error: "Selected request exceeds 256 KB." });
        chunks.push(chunk);
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const keys = ["model", "stream", "messages", "response_format"];
      if (
        !payload ||
        Object.keys(payload).some((k) => !keys.includes(k)) ||
        payload.model !== model ||
        payload.stream !== false ||
        !Array.isArray(payload.messages) ||
        payload.messages.length !== 2 ||
        payload.messages[0]?.role !== "system" ||
        payload.messages[1]?.role !== "user" ||
        payload.messages.some(
          (m) =>
            typeof m.content !== "string" ||
            Object.keys(m).some((k) => !["role", "content"].includes(k)),
        ) ||
        (payload.response_format !== undefined &&
          (payload.response_format?.type !== "json_object" ||
            Object.keys(payload.response_format).length !== 1))
      )
        return send(400, {
          error:
            "Request does not match the configured model and chat contract.",
        });
      const response = await fetcher(target, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
        },
        credentials: "omit",
        redirect: "error",
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok)
        return send(502, { error: "Configured provider failed." });
      const reader = response.body.getReader();
      let output = "",
        length = 0;
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 2_000_000) {
          await reader.cancel();
          throw new Error("Oversized response");
        }
        output += decoder.decode(value, { stream: true });
      }
      output += decoder.decode();
      const data = JSON.parse(output),
        content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim())
        throw new Error("No content");
      // Return only content. Provider headers, errors and credentials are never relayed.
      send(200, { choices: [{ message: { content } }] });
    } catch {
      send(502, {
        error: "Generation failed. Existing learner work is unchanged.",
      });
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const server = createGateway({
      upstream: process.env.LUMEN_AI_UPSTREAM,
      key: process.env.LUMEN_AI_KEY,
      model: process.env.LUMEN_AI_MODEL,
    });
    server.listen(11435, "127.0.0.1", () =>
      console.log(
        "Lumen credential gateway listening on 127.0.0.1:11435. No generation occurs until a reviewed request is sent.",
      ),
    );
    server.on("error", () => {
      console.error("Gateway could not listen.");
      process.exitCode = 1;
    });
  } catch {
    console.error(
      "Configure LUMEN_AI_UPSTREAM (HTTPS chat-completions URL), LUMEN_AI_KEY and LUMEN_AI_MODEL before starting the optional gateway.",
    );
    process.exitCode = 1;
  }
}
