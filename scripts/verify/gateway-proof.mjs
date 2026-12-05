import { createGateway } from "../ai-gateway.mjs";
import { strict as assert } from "node:assert";
import { writeFile } from "node:fs/promises";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const forwarded = [];
let fail = false;
const server = createGateway({
  origin: LUMEN_ORIGIN,
  upstream: "https://provider.invalid/v1/chat/completions",
  key: "synthetic-secret",
  model: "fixture",
  fetcher: async (url, options) => {
    forwarded.push({ url: String(url), options });
    if (fail) throw new Error("private provider error synthetic-secret");
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: "你好. Synthetic gateway draft." } }],
        private: "synthetic-secret",
      }),
    );
  },
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const endpoint = "http://127.0.0.1:" + server.address().port + "/api/chat",
  origin = LUMEN_ORIGIN;
const payload = {
  model: "fixture",
  stream: false,
  messages: [
    { role: "system", content: "Synthetic instruction" },
    { role: "user", content: "你好" },
  ],
};
const send = (body = payload, from = origin) =>
  fetch(endpoint, {
    method: "POST",
    headers: { Origin: from, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
try {
  assert.equal((await send(payload, "https://unexpected.invalid")).status, 403);
  assert.equal(forwarded.length, 0);
  assert.equal((await send({ ...payload, model: "other" })).status, 400);
  assert.equal(forwarded.length, 0);
  assert.equal(
    (await send({ ...payload, apiKey: "never-forward" })).status,
    400,
  );
  const response = await send();
  assert.equal(response.status, 200);
  const raw = await response.text();
  assert.ok(!raw.includes("synthetic-secret"));
  assert.ok(raw.includes("你好"));
  assert.equal(
    forwarded[0].options.headers.Authorization,
    "Bearer synthetic-secret",
  );
  assert.equal(forwarded[0].options.redirect, "error");
  assert.equal(forwarded[0].options.credentials, "omit");
  assert.deepEqual(JSON.parse(forwarded[0].options.body), payload);
  fail = true;
  const failed = await send();
  assert.equal(failed.status, 502);
  assert.ok(!(await failed.text()).includes("synthetic-secret"));
  await writeFile(
    "outputs/ai-gateway-verification.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        status: "passed",
        checks: [
          "Exact origin enforced",
          "Unknown fields and models refused",
          "Previewed payload forwarded exactly",
          "Server-side synthetic credential only",
          "Redirects refused",
          "Provider error and metadata redacted",
          "UTF-8 content preserved",
        ],
        scope:
          "Injected provider transport; no external request or paid provider enabled",
      },
      null,
      2,
    ),
  );
  console.log("PASS credential gateway privacy and transport contract");
} finally {
  await new Promise((r) => server.close(r));
}
