import { test, expect } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { devtoolsResponse } from "./devtools-http.mjs";

test("DevTools probes consume the body, request connection close and confirm socket closure without a shared pool", async () => {
  const connections = new Set();
  const headers = [];
  const server = createServer((request, response) => { headers.push(request.headers.connection); response.end('{"Browser":"synthetic"}'); });
  server.on("connection", (socket) => { connections.add(socket); socket.once("close", () => connections.delete(socket)); });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const url = `http://127.0.0.1:${server.address().port}/json/version`;
    for (let i = 0; i < 3; i++) {
      const response = await devtoolsResponse(url);
      expect(response.ok).toBe(true);
      expect(JSON.parse(response.body)).toEqual({ Browser: "synthetic" });
    }
    await new Promise((done) => setImmediate(done));
    expect(headers).toEqual(["close", "close", "close"]);
    expect(connections.size).toBe(0);
  } finally { server.closeAllConnections(); await new Promise((done) => server.close(done)); }
});

test("DevTools probes destroy oversized and stalled responses within bounds", async () => {
  const server = createServer((request, response) => { if (request.url === "/large") response.end("x".repeat(100)); else response.write("incomplete"); });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    await expect(devtoolsResponse(base + "/large", { maxBytes: 10 })).rejects.toThrow(/byte bound/);
    await expect(devtoolsResponse(base + "/stalled", { timeoutMs: 50 })).rejects.toThrow(/timed out/);
  } finally { server.closeAllConnections(); await new Promise((done) => server.close(done)); }
});
