// Synthetic large workspace for performance checks. No real learner data.
// Build and run with: node scripts/fixtures/make-large-workspace.mjs [out.json]
import { demo } from "../../src/demo";
import { newSet, newCard, defaults, type Workspace } from "../../src/model";
import { createSession, attempt, applyAttempts } from "../../src/engine";
import {
  newItem,
  saveCollection,
  startRun,
  answerRun,
  checkPractice,
  submitRun,
  type ChoiceItem,
} from "../../src/assessment";
import { backup } from "../../src/storage";

export function largeWorkspace({
  sets = 50,
  cardsPerSet = 100,
  sessions = 500,
  attemptsPerSession = 100,
  items = 200,
  questionRuns = 100,
} = {}) {
  // Deterministic pseudo-random so before/after runs see the same data.
  let seed = 1;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const realRandom = Math.random;
  Math.random = rand;
  const day = 86400000,
    start = Date.UTC(2026, 0, 1);
  let w: Workspace = demo();
  for (let s = 0; s < sets; s++) {
    const set = {
      ...newSet(),
      title: `Synthetic set ${s + 1}`,
      updated: start,
      cards: Array.from({ length: cardsPerSet }, (_, i) => ({
        ...newCard(),
        term: `term ${s}-${i}`,
        definition: `definition ${s}-${i} ${"lorem ".repeat(i % 5)}`.trim(),
        tags: `tag${i % 7}`,
      })),
    };
    w.sets.push(set);
  }
  const synthetic = w.sets.filter((x) => x.title.startsWith("Synthetic"));
  for (let n = 0; n < sessions; n++) {
    const set = synthetic[n % synthetic.length];
    const session = createSession(w, [set.id], "Write", {
      ...defaults,
      count: attemptsPerSession,
    });
    const t0 = start + Math.floor((n / sessions) * 280) * day;
    session.attempts = session.questions
      .slice(0, attemptsPerSession)
      .map((q, i) => ({
        ...attempt(q, rand() < 0.7 ? q.expected : "miss", session.options),
        time: t0 + i * 20000,
      }));
    session.index = session.questions.length - 1;
    session.done = true;
    session.started = t0;
    session.ended = t0 + attemptsPerSession * 20000;
    w.sessions.push(session);
  }
  w = applyAttempts(
    w,
    w.sessions.flatMap((s) => s.attempts).sort((a, b) => a.time - b.time),
  );
  const source = w.sources[0];
  const quote = {
    id: source.id,
    revision: source.current,
    title: source.title,
    excerpt: source.revisions[0].text.slice(0, 200),
  };
  const collection = {
    id: "synthetic-collection",
    title: "Synthetic questions",
    updated: start,
    items: Array.from({ length: items }, (_, i): ChoiceItem => ({
      ...newItem(quote),
      prompt: `Synthetic question ${i + 1}?`,
      options: [
        { id: "a", text: `Answer A ${i}`, rationale: "A" },
        { id: "b", text: `Answer B ${i}`, rationale: "B" },
        { id: "c", text: `Answer C ${i}`, rationale: "C" },
      ],
      key: ["a"],
      explanation: "Synthetic.",
      hints: ["Synthetic hint."],
    })),
  };
  w = saveCollection(w, collection);
  const saved = w.questionCollections!.find((c) => c.id === collection.id)!;
  for (let r = 0; r < questionRuns; r++) {
    const t = start + r * day;
    const chosen = saved.items.slice((r * 10) % items, ((r * 10) % items) + 10);
    w = startRun(w, saved, "practice", chosen, 0, t);
    const runId = w.assessmentRuns!.at(-1)!.id;
    for (const q of chosen) {
      w = answerRun(w, runId, q.id, [rand() < 0.7 ? "a" : "b"], t + 1);
      w = checkPractice(w, runId, q.id, t + 2);
    }
    w = submitRun(w, runId, t + 3);
  }
  Math.random = realRandom;
  return w;
}
export const largeBackup = () => backup(largeWorkspace());

// Media-heavy variant for A2: text-bearing PDF originals (exact bytes as data
// URLs, page extraction like the PDF.js adapter) and card images. The bytes are
// deterministic noise; storage cost depends on size, not on valid PDF syntax.
export function mediaWorkspace({
  pdfs = 30,
  pdfBytes = 4 * 1024 * 1024,
  pagesPerPdf = 40,
  images = 400,
  imageBytes = 150 * 1024,
} = {}) {
  let seed = 7;
  const byte = () => (seed = (seed * 48271) % 2147483647) & 255;
  const b64 = (n: number) => {
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = byte();
    let s = "";
    for (let i = 0; i < n; i += 0x8000)
      s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const w = largeWorkspace({ sets: 10, sessions: 50 });
  const start = Date.UTC(2026, 0, 1);
  for (let d = 0; d < pdfs; d++) {
    const pages = Array.from({ length: pagesPerPdf }, (_, i) => ({
      number: i + 1,
      text: `Synthetic document ${d + 1}, page ${i + 1}. ${"Extracted prose about a topic. ".repeat(100)}`,
    }));
    const text = pages.map((p) => `Page ${p.number}\n${p.text}`).join("\n\n");
    const revision = {
      id: `media-rev-${d}`,
      text,
      original: "data:application/pdf;base64," + b64(pdfBytes),
      name: `synthetic-${d + 1}.pdf`,
      modified: start,
      created: start,
      extraction: {
        adapter: "pdfjs" as const,
        version: "synthetic",
        warnings: [],
        pages,
      },
    };
    w.sources.push({
      id: `media-source-${d}`,
      title: `Synthetic PDF ${d + 1}`,
      location: "",
      author: "",
      kind: "pdf",
      revisions: [revision],
      current: revision.id,
      missing: false,
    });
  }
  const cards = w.sets
    .filter((s) => s.title.startsWith("Synthetic"))
    .flatMap((s) => s.cards);
  for (let i = 0; i < images && i < cards.length; i++)
    cards[i].definitionImage = "data:image/jpeg;base64," + b64(imageBytes);
  return w;
}
export const mediaBackup = (o?: Parameters<typeof mediaWorkspace>[0]) =>
  backup(mediaWorkspace(o));
