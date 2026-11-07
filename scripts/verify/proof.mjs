// One-command browser proof. Run with `npm run proof` (builds first).
// Generates the synthetic EMT fixture, serves dist/ on its own port (never 5173, so the
// real-data origin is untouched), runs the quiz-flow proof in isolated in-memory Chrome
// contexts, then stops the server. Synthetic data only; this is not human acceptance.
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const port = Number(process.env.LUMEN_PROOF_PORT || 5192);
if (port === 5173) throw new Error("Refusing to use the real-data origin port 5173.");
const origin = `http://127.0.0.1:${port}`;

const fixture = spawnSync(
  "npx",
  ["vitest", "run", "src/emt-proof-fixture.test.ts"],
  { env: { ...process.env, EMT_PROOF_OUT: "work/emt-proof" }, stdio: "inherit" },
);
if (fixture.status !== 0) process.exit(fixture.status ?? 1);

const server = spawn(
  "npx",
  ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { stdio: "ignore" },
);
let code = 1;
try {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    if (server.exitCode !== null)
      throw new Error(`Preview exited early; is port ${port} already in use?`);
    await sleep(200);
  }
  const proof = spawnSync("node", ["scripts/verify/emt-quiz-proof.mjs"], {
    env: { ...process.env, LUMEN_URL: origin },
    stdio: "inherit",
  });
  code = proof.status ?? 1;
  const a11y = spawnSync("node", ["scripts/verify/a11y-proof.mjs"], {
    env: { ...process.env, LUMEN_URL: origin },
    stdio: "inherit",
  });
  code = code || (a11y.status ?? 1);
} finally {
  server.kill();
}
process.exit(code);
