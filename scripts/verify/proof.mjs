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
  process.execPath,
  ["node_modules/vitest/vitest.mjs", "run", "src/emt-proof-fixture.test.ts", "src/transfer-practice.test.ts", "src/stage3-proof-fixture.test.ts"],
  { env: { ...process.env, EMT_PROOF_OUT: "work/emt-proof", STAGE3_PROOF_OUT: "work/stage3-proof" }, stdio: "inherit" },
);
if (fixture.status !== 0) process.exit(fixture.status ?? 1);

const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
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
if (code === 0 && process.argv.includes("--practice")) {
  for (const suite of [
    "question-formats", "quiz-annotations", "quiz-review-pages", "quiz-review-filters",
    "structured-feedback", "quiz-shortcuts", "question-activity", "quiz-report-export", "answer-review-export",
    "quiz-objective-diagnostics", "quiz-annotation-search", "earlier-choices", "author-option-explanations", "emt-evidence", "adaptive-practice", "learner-recovery", "course-setup", "reviewed-topics", "unmarked-history", "quiz-hub-setup", "term-help", "question-draft-lookup", "offline-update",
  ]) {
    const check = spawnSync(process.execPath, [`scripts/verify/${suite}-proof.mjs`], {
      stdio: "inherit",
      env: suite === "question-draft-lookup" ? { ...process.env, LUMEN_DRAFT_LOOKUP_DIST: "dist" } : process.env,
    });
    code = check.status ?? 1;
    if (code) break;
  }
}
process.exit(code);
