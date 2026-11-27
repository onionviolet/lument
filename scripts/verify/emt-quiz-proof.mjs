// Run against a production preview: LUMEN_URL=http://127.0.0.1:5192 node scripts/verify/emt-quiz-proof.mjs
import { chromium } from "playwright";

const chrome = await chromium.launchServer({ headless: true, channel: "chrome", host: "127.0.0.1" });
const checksUrl = new URL("./emt-quiz-checks.mjs", import.meta.url);
checksUrl.searchParams.set("endpoint", chrome.wsEndpoint());
let checks;
try {
  checks = await import(checksUrl.href);
} finally {
  // Stop the owned Chrome tree together. On Windows, lingering Chrome children
  // can keep Playwright waiting on shutdown pipes after the browser has exited.
  await chrome.kill();
}
await checks.writeReport();
