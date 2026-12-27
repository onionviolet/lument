// A connected assistant's requests, sent through the app's own request hook in a hidden browser.
// Marking a course "Not allowed" is the learner's reminder, so every answer must stay the same.
// A wrong course, set or source still gets its ordinary error. Synthetic data only, no build needed.
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";

const code = (await build({ stdin: { sourcefile: "harness.tsx", resolveDir: process.cwd(), loader: "tsx", contents: `
  import { createRoot } from "react-dom/client";
  import { blank, newCard, newSet } from "./src/model"; import { useAgentRequests } from "./src/useAgentRequests";
  const w = blank();
  const course = (id, sourceId, setId) => ({ id, title: "Synthetic " + id, subject: "", description: "", questionCollectionIds: ["q-" + id],
    objectives: [{ id: "o-" + id, title: "Objective " + id, sourceId, setId, introduced: false, studied: false, activity: {} }] });
  const source = (id) => ({ id, title: id, location: "", author: "", kind: "text", current: "r1", missing: false, revisions: [{ id: "r1", created: 1, name: id, text: "zebrafinch " + id }] });
  const set = (id) => ({ ...newSet("Set " + id), id, cards: [{ ...newCard(), id: "card-" + id, term: "one", definition: "first" }] });
  w.courses = [course("noted", "s1", "set1"), course("open", "s2", "set2")];
  w.sources = [source("s1"), source("s2")]; w.sets = [set("set1"), set("set2")];
  w.questionCollections = [{ id: "q-noted", title: "Noted questions", items: [], updated: 1 }];
  if (location.hash === "#marked") w.coursePolicies = [{ id: "noted", aiHelp: "not-allowed", collected: [], examWindows: [], updated: 1 }];
  localStorage.clear();
  const course1 = { courseId: "noted" };
  const asks = { sets: { kind: "list-sets" }, collections: { kind: "list-collections" }, sources: { kind: "list-course-sources", ...course1 },
    objectives: { kind: "list-course-objectives", ...course1 }, text: { kind: "read-source-revision", sourceId: "s1", ...course1 },
    drafts: { kind: "list-course-question-drafts", ...course1 }, readings: { kind: "list-readings", ...course1 },
    wrongCourse: { kind: "list-course-sources", courseId: "gone" }, wrongSource: { kind: "read-source-revision", sourceId: "s2", ...course1 },
    wrongSet: { kind: "update-set", setId: "gone", title: "New title" } };
  let queue = Object.entries(asks).map(([id, ask]) => ({ version: 1, id, ...ask }));
  window.receipts = {};
  window.lumenDesktop = { requests: { take: async () => queue.splice(0), onRequest: () => () => {}, receipt: async (id, receipt) => { window.receipts[id] = receipt; window.count = Object.keys(window.receipts).length; } } };
  window.expected = Object.keys(asks).length;
  function Harness() { useAgentRequests(w, (change) => { change(w); }, () => {}, () => {}, () => true); return null; }
  createRoot(document.getElementById("root")).render(<Harness />);
` }, bundle: true, format: "esm", jsx: "automatic", write: false, outdir: "out",
  plugins: [{ name: "links", setup(b) { b.onResolve({ filter: /\?(url|worker|raw|inline)/ }, (a) => ({ path: a.path, namespace: "link" })); b.onLoad({ filter: /.*/, namespace: "link" }, () => ({ contents: "export default ''" })); } }],
  loader: { ".woff2": "empty", ".woff": "empty", ".ttf": "empty" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env.BASE_URL": '"/"' } })).outputFiles.find((f) => f.path.endsWith(".js")).text;

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-background-networking", "--no-first-run"] });
try {
  const ask = async (hash) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await context.route("**/*", (route) => new URL(route.request().url()).pathname === "/harness.js"
      ? route.fulfill({ contentType: "text/javascript", body: code })
      : route.fulfill({ contentType: "text/html", body: '<!doctype html><div id="root"></div><script type="module" src="/harness.js"></script>' }));
    await page.goto("http://127.0.0.1:5999/" + hash);
    await page.waitForFunction(() => window.count === window.expected, undefined, { timeout: 15000 }).catch(() => { throw new Error("Not every request was answered. " + errors.join(" ")); });
    const receipts = await page.evaluate(() => window.receipts);
    await context.close();
    return receipts;
  };
  const plain = await ask(""), marked = await ask("#marked");
  for (const id of ["sets", "collections", "sources", "objectives", "text", "drafts", "readings"]) {
    expect(plain[id].ok, id + ": " + plain[id].error).toBe(true);
    expect(marked[id].ok, id + " on a marked course: " + marked[id].error).toBe(true);
  }
  const steady = (r) => JSON.parse(JSON.stringify(r, (key, value) => (key === "updated" ? 0 : value)));
  expect(steady(marked)).toEqual(steady(plain));
  expect(marked.sets.sets.map((s) => s.id ?? s.setId)).toEqual(["set1", "set2"]);
  expect(marked.collections.collections).toHaveLength(1);
  expect(marked.text.text).toBe("zebrafinch s1");
  console.log("ok  seven kinds of request get the same answer when the course is marked Not allowed");
  expect(marked.wrongCourse).toEqual({ ok: false, error: "The configured course is unavailable." });
  expect(marked.wrongSource).toEqual({ ok: false, error: "This source does not belong to the configured course." });
  expect(marked.wrongSet).toEqual({ ok: false, error: "The requested set no longer exists." });
  console.log("ok  a wrong course, source or set still gets its ordinary error");
  console.log("2 checks passed");
} finally {
  await browser.close();
}
