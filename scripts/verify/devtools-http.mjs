import { get } from "node:http";

// Debug probes must leave no idle pooled HTTP socket attached to WebView2 at
// native shutdown. Resolve only after a bounded response AND socket closure.
export function devtoolsResponse(url, { timeoutMs = 1500, maxBytes = 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    let outcome, socketClosed = false, settled = false;
    const finish = () => {
      if (settled || !outcome || !socketClosed) return;
      settled = true;
      clearTimeout(timer);
      if (outcome.error) reject(outcome.error);
      else resolve(outcome.value);
    };
    const request = get(url, { agent: false, headers: { Connection: "close" } }, (response) => {
      const chunks = [];
      let bytes = 0;
      response.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > maxBytes) response.destroy(new Error("DevTools response exceeded its byte bound."));
        else chunks.push(chunk);
      });
      response.on("end", () => {
        outcome = { value: { ok: response.statusCode >= 200 && response.statusCode < 300, status: response.statusCode, body: Buffer.concat(chunks).toString("utf8") } };
        finish();
      });
      response.on("error", (error) => { outcome = { error }; request.destroy(error); finish(); });
    });
    request.on("socket", (socket) => socket.once("close", () => { socketClosed = true; finish(); }));
    request.on("error", (error) => { outcome = { error }; if (!request.socket) socketClosed = true; finish(); });
    const timer = setTimeout(() => request.destroy(new Error("DevTools response/closure timed out.")), timeoutMs);
    timer.unref();
  });
}
