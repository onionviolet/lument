// Requests a local agent sends through `scripts/lumen request FILE`. The desktop shell
// reads the file and queues it; this module validates it and decides the receipt.
// A refused request changes nothing.
import type { SetData } from "./model";
import { setFromLesson, setFromRequest } from "./set-import";

export type AgentRequest =
  | { version: 1; id: string; kind: "create-set"; set: unknown }
  | { version: 1; id: string; kind: "list-sets" }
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
  | { ok: true; kind: "set-created"; setId: string; title: string; cardCount: number; repeated?: boolean }
  | { ok: true; kind: "sets"; sets: SetSummary[] }
  | { ok: false; error: string };

export type RequestContext = {
  sets: () => SetData[];
  add: (set: SetData) => void;
  // Resolves to the set as read back from durable storage, or undefined.
  saved: (id: string) => Promise<SetData | undefined>;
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

export async function handleRequest(raw: unknown, context: RequestContext): Promise<Receipt> {
  try {
    const request = raw as AgentRequest;
    if (!request || request.version !== 1 || typeof request.id !== "string")
      throw new Error("Unsupported request format.");
    if (request.kind === "list-sets") return { ok: true, kind: "sets", sets: summarize(context.sets()) };
    const repeat = context.done.get(request.id);
    if (repeat) return repeat.ok && repeat.kind === "set-created" ? { ...repeat, repeated: true } : repeat;
    let set: SetData;
    if (request.kind === "create-set") set = setFromRequest(request.set);
    else if (request.kind === "lesson-set") {
      if (typeof request.markdown !== "string" || typeof request.path !== "string")
        throw new Error("The lesson could not be read.");
      set = setFromLesson(request.markdown, request.path, request.title, request.description);
    } else throw new Error("Unsupported request kind.");
    context.add(set);
    const stored = await context.saved(set.id);
    if (!stored || stored.cards.length !== set.cards.length)
      throw new Error("The set was added but could not be confirmed in storage. Check Lumen before retrying.");
    const receipt: Receipt = {
      ok: true,
      kind: "set-created",
      setId: stored.id,
      title: stored.title,
      cardCount: stored.cards.length,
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
