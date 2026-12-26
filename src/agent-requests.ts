// Requests a local agent sends through `scripts/lumen request FILE`. The desktop shell
// reads the file and queues it; this module validates it and decides the receipt.
// A refused request changes nothing.
import type { SetData } from "./model";
import { setFromLesson, setFromRequest, setPatchFromRequest } from "./set-import";
import type { PreparedQuestionImport, QuestionDraftReceipt } from "./agent-question-drafts";
import type { QuestionCorrectionInput, QuestionCorrectionReceipt } from "./agent-question-corrections";

export type AgentRequest =
  | { version: 1; id: string; kind: "create-set"; set: unknown }
  | { version: 1; id: string; kind: "list-sets" }
  | { version: 1; id: string; kind: "import-question-draft"; draft: unknown; courseId?: string }
  | ({ version: 1; id: string; kind: "correct-question-draft" } & QuestionCorrectionInput)
  | { version: 1; id: string; kind: "update-set"; courseId?: string; setId: string; title?: string; description?: string; cards?: unknown[]; expectedUpdated?: string }
  | {
      version: 1;
      id: string;
      kind: "lesson-set";
      path: string;
      markdown: string;
      title?: string;
      description?: string;
    };

export type SetSummary = {
  id: string;
  title: string;
  cardCount: number;
  updated: string;
  archived: boolean;
  demo: boolean;
};

export type Receipt =
  | { ok: true; kind: "agent-access" }
  | QuestionDraftReceipt
  | QuestionCorrectionReceipt
  | { ok: true; kind: "set-created"; setId: string; title: string; cardCount: number; repeated?: boolean }
  | { ok: true; kind: "set-updated"; setId: string; title: string; cardCount: number; addedCardCount: number; updated: string; repeated?: boolean }
  | { ok: true; kind: "sets"; sets: SetSummary[] }
  | { ok: false; error: string };

export type RequestContext = {
  sets: () => SetData[];
  add?: (set: SetData) => void;
  // Apply against the latest workspace, including edits not yet persisted.
  mutate?: (change: (sets: SetData[]) => { sets: SetData[]; set: SetData }) => Promise<SetData>;
  // Resolves to the set as read back from durable storage, or undefined.
  saved: (id: string, matches: (set: SetData) => boolean) => Promise<SetData | undefined>;
  importQuestions?: (draft: unknown, courseId?: unknown) => Promise<PreparedQuestionImport>;
  correctQuestion?: (input: QuestionCorrectionInput) => Promise<PreparedQuestionImport<QuestionCorrectionReceipt>>;
  savedQuestions?: (prepared: PreparedQuestionImport<QuestionDraftReceipt | QuestionCorrectionReceipt>) => Promise<boolean>;
  // Receipts for request IDs that were already applied on this device.
  done: Map<string, Receipt>;
};

export const summarize = (sets: SetData[]): SetSummary[] =>
  sets.map((s) => ({
    id: s.id,
    title: s.title,
    cardCount: s.cards.length,
    updated: new Date(s.updated).toISOString(),
    archived: s.archived,
    demo: !!s.demo,
  }));

const sameCard = (a: SetData["cards"][number], b: SetData["cards"][number]) =>
  a.term === b.term && a.definition === b.definition && JSON.stringify(a.alternatives) === JSON.stringify(b.alternatives);
const sameCreatedSet = (stored: SetData, expected: SetData) => {
  if (stored.title !== expected.title || stored.description !== expected.description) return false;
  const byId = new Map(stored.cards.map((card) => [card.id, card]));
  return expected.cards.every((card) => { const actual = byId.get(card.id); return !!actual && sameCard(actual, card); });
};

export async function handleRequest(raw: unknown, context: RequestContext): Promise<Receipt> {
  try {
    const request = raw as AgentRequest;
    if (!request || request.version !== 1 || typeof request.id !== "string" || !request.id.trim() || request.id.length > 200)
      throw new Error("Unsupported request format.");
    if (request.kind === "list-sets") return { ok: true, kind: "sets", sets: summarize(context.sets()) };
    const repeat = context.done.get(request.id);
    if (repeat) {
      const questionRequest = request.kind === "import-question-draft" || request.kind === "correct-question-draft";
      const questionReceipt = repeat.ok && (repeat.kind === "question-draft-imported" || repeat.kind === "question-draft-corrected");
      if (questionRequest || questionReceipt) {
        const matches = (request.kind === "import-question-draft" && repeat.ok && repeat.kind === "question-draft-imported" && request.courseId === repeat.courseId) ||
          (request.kind === "correct-question-draft" && repeat.ok && repeat.kind === "question-draft-corrected" && request.courseId === repeat.courseId);
        if (!matches) throw new Error("This request ID is already in use. Choose a new request ID.");
      }
      return repeat.ok && (repeat.kind === "set-created" || repeat.kind === "set-updated" || questionReceipt)
        ? { ...repeat, repeated: true }
        : repeat;
    }
    if (request.kind === "correct-question-draft") {
      if (Object.keys(request).some((key) => !["version", "id", "kind", "draftId", "itemId", "expectedQuestion", "question", "courseId"].includes(key))) throw new Error("Unknown question correction fields.");
      if (!context.correctQuestion || !context.savedQuestions) throw new Error("Question corrections are unavailable in this context.");
      const prepared = await context.correctQuestion(request);
      if (!await context.savedQuestions(prepared)) throw new Error("The question correction could not be confirmed in storage. Retry the same request ID after checking Lumen.");
      context.done.set(request.id, prepared.receipt);
      return prepared.receipt;
    }
    if (request.kind === "import-question-draft") {
      if (Object.keys(request).some((key) => !["version", "id", "kind", "draft", "courseId"].includes(key))) throw new Error("Unknown question draft request fields.");
      if (!context.importQuestions || !context.savedQuestions) throw new Error("Question imports are unavailable in this context.");
      const prepared = await context.importQuestions(request.draft, request.courseId);
      if (!await context.savedQuestions(prepared)) throw new Error("The question draft could not be confirmed in storage. Retry the same request ID after checking Lumen.");
      context.done.set(request.id, prepared.receipt);
      return prepared.receipt;
    }
    const prefix = `agent:${encodeURIComponent(request.id)}`;
    const mutate = async (change: (sets: SetData[]) => { sets: SetData[]; set: SetData }) => {
      if (context.mutate) return context.mutate(change);
      const before = context.sets(), next = change(before);
      if (before.some((s) => s.id === next.set.id)) {
        if (next.set === before.find((s) => s.id === next.set.id)) return next.set;
        throw new Error("Set updates are unavailable in this context.");
      }
      if (!context.add) throw new Error("Set mutations are unavailable in this context.");
      context.add(next.set);
      return next.set;
    };
    if (request.kind === "update-set") {
      const { version: _version, id: _id, kind: _kind, courseId: _courseId, ...input } = request;
      const patch = setPatchFromRequest(input);
      const cards = patch.cards?.map((card, i) => ({ ...card, id: `${prefix}:card:${i}` })) || [];
      let repeated = false;
      const expected = await mutate((sets) => {
        const current = sets.find((s) => s.id === patch.setId);
        if (!current) throw new Error("The requested set no longer exists.");
        const byId = new Map(current.cards.map((card) => [card.id, card]));
        const existingCount = cards.reduce((count, card) => count + Number(byId.has(card.id)), 0);
        if (existingCount && (existingCount !== cards.length || !cards.every((card) => { const actual = byId.get(card.id); return !!actual && sameCard(actual, card); })))
          throw new Error("This request ID conflicts with an earlier append. Use a new request ID.");
        if (cards.length && existingCount === cards.length) {
          if ((patch.title !== undefined && patch.title !== current.title) || (patch.description !== undefined && patch.description !== current.description))
            throw new Error("This request was appended, but its metadata has changed. Check the set before retrying.");
          repeated = true;
          return { sets, set: current };
        }
        if (patch.expectedUpdated !== undefined && new Date(current.updated).toISOString() !== patch.expectedUpdated)
          throw new Error("The set changed since list_sets. Read its latest updated value before retrying.");
        if (!cards.length && (patch.title === undefined || patch.title === current.title) && (patch.description === undefined || patch.description === current.description))
          throw new Error("This update would change nothing.");
        const set = { ...current, ...(patch.title !== undefined ? { title: patch.title } : {}), ...(patch.description !== undefined ? { description: patch.description } : {}),
          cards: [...current.cards, ...cards], updated: Math.max(Date.now(), current.updated + 1) };
        return { sets: sets.map((s) => s.id === set.id ? set : s), set };
      });
      const expectedIds = expected.cards.map((card) => card.id);
      const matches = (stored: SetData) => {
        if ((patch.title !== undefined && stored.title !== patch.title) || (patch.description !== undefined && stored.description !== patch.description)) return false;
        const byId = new Map(stored.cards.map((card) => [card.id, card]));
        return cards.every((card) => { const actual = byId.get(card.id); return !!actual && sameCard(actual, card); }) &&
          expectedIds.every((id) => byId.has(id));
      };
      const stored = await context.saved(expected.id, matches);
      if (!stored || !matches(stored)) throw new Error("The update could not be confirmed in storage. Check Lumen before retrying.");
      const receipt: Receipt = { ok: true, kind: "set-updated", setId: stored.id, title: stored.title, cardCount: stored.cards.length,
        addedCardCount: cards.length, updated: new Date(stored.updated).toISOString(), ...(repeated ? { repeated: true } : {}) };
      context.done.set(request.id, receipt);
      return receipt;
    }
    let set: SetData;
    if (request.kind === "create-set") set = setFromRequest(request.set);
    else if (request.kind === "lesson-set") {
      if (typeof request.markdown !== "string" || typeof request.path !== "string")
        throw new Error("The lesson could not be read.");
      set = setFromLesson(request.markdown, request.path, request.title, request.description);
    } else throw new Error("Unsupported request kind.");
    set = { ...set, id: `${prefix}:set`, cards: set.cards.map((card, i) => ({ ...card, id: `${prefix}:card:${i}` })) };
    const expected = set;
    let repeated = false;
    await mutate((sets) => {
      const existing = sets.find((s) => s.id === expected.id);
      if (existing) {
        if (!sameCreatedSet(existing, expected)) throw new Error("This request ID belongs to a different set. Use a new request ID.");
        repeated = true;
        return { sets, set: existing };
      }
      return { sets: [...sets, expected], set: expected };
    });
    const stored = await context.saved(set.id, (s) => sameCreatedSet(s, expected));
    if (!stored || !sameCreatedSet(stored, expected))
      throw new Error("The set was added but could not be confirmed in storage. Check Lumen before retrying.");
    const receipt: Receipt = {
      ok: true,
      kind: "set-created",
      setId: stored.id,
      title: stored.title,
      cardCount: stored.cards.length,
      ...(repeated ? { repeated: true } : {}),
    };
    context.done.set(request.id, receipt);
    return receipt;
  } catch (error) {
    return { ok: false, error: (error as Error).message || String(error) };
  }
}

const doneKey = "lumen.agent-requests.v1";
export function readDone(): Map<string, Receipt> {
  try {
    const entries = JSON.parse(localStorage.getItem(doneKey) || "[]");
    return new Map(Array.isArray(entries) ? entries : []);
  } catch {
    return new Map();
  }
}
export function writeDone(done: Map<string, Receipt>) {
  try {
    localStorage.setItem(doneKey, JSON.stringify([...done].slice(-200)));
  } catch {
    // Duplicate protection is best effort; the receipt itself still reaches the agent.
  }
}
