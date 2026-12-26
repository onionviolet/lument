import { aiContextRef, requireAIContext } from "./ai-policy";
import { questionAIContext } from "./agent-sources";
// Agent-requested import of a question-collection backup (.lumen.zip), the MCP
// equivalent of Settings > Restore validated backup, narrowed to practice content.
//
// Contract (2026-12-02, Weibao's request): an agent may add runnable collections
// whose items it reviewed against their bound sources (status "reviewed",
// keyOrigin "agent", a sourceReview fingerprint). It may not claim learner
// attestation ("learner" keys, "verified" status) or bring learner history
// (attempts, runs, evidence, sessions, reviews). queue_question_draft is unchanged
// and still draft-only. A refused import changes nothing.
import type { Workspace } from "./model";
import type { QuestionCollection } from "./assessment";
import { merge } from "./storage";
import { importedDraftFingerprint } from "./emt";
import type { PreparedQuestionImport } from "./agent-question-drafts";

export type BackupImportReceipt = {
  ok: true;
  kind: "backup-imported";
  collections: { id: string; title: string; itemCount: number }[];
  sources: number;
  notes: number;
  repeated?: boolean;
};

export type CollectionSummary = {
  id: string;
  title: string;
  itemCount: number;
  statuses: Record<string, number>;
  updated: string;
};

const BATCH = "agent-backup";
const ALLOWED = new Set(["questionCollections", "sources", "notes"]);

const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);

export function summarizeCollections(w: Workspace | null): CollectionSummary[] {
  return (w?.questionCollections || []).map((c) => {
    const statuses: Record<string, number> = {};
    for (const q of c.items) {
      const s = q.meta?.status || "unmarked";
      statuses[s] = (statuses[s] || 0) + 1;
    }
    return { id: c.id, title: c.title, itemCount: c.items.length, statuses, updated: new Date(c.updated || 0).toISOString() };
  });
}

// Throws with a learner-readable reason when the incoming workspace is outside the contract.
export function guardBackupImport(incoming: Workspace) {
  for (const [key, value] of Object.entries(incoming)) {
    if (ALLOWED.has(key) || !Array.isArray(value)) continue;
    if (value.length) throw new Error(`Agent backup imports carry question collections, their sources and notes only; this backup also has ${key}.`);
  }
  const collections = incoming.questionCollections || [];
  if (!collections.length) throw new Error("This backup has no question collections to import.");
  for (const c of collections)
    for (const q of c.items) {
      if (q.meta?.keyOrigin === "learner" || q.meta?.status === "verified")
        throw new Error(`“${c.title}” claims learner confirmation. Agents cannot import learner-attested keys.`);
      if (q.meta?.status !== "reviewed" || q.meta?.keyOrigin !== "agent" || !q.meta?.audit?.sourceReview)
        throw new Error(`“${c.title}” has questions without an agent source review. Use queue_question_draft for unreviewed questions.`);
    }
}

const sameCollections = (current: Workspace, incoming: QuestionCollection[]) =>
  incoming.every((c) => {
    const have = (current.questionCollections || []).find((x) => x.id === c.id);
    if (!have || have.items.length !== c.items.length) return false;
    const byId = new Map(have.items.map((q) => [q.id, q]));
    return c.items.every((q) => {
      const actual = byId.get(q.id);
      return !!actual && importedDraftFingerprint(actual, BATCH) === importedDraftFingerprint(q, BATCH);
    });
  });

export function prepareBackupImport(current: Workspace, incoming: Workspace): PreparedQuestionImport<BackupImportReceipt> {
  guardBackupImport(incoming);
  const collections = incoming.questionCollections || [];
  requireAIContext(current, [
    ...incoming.sources.map((source) => aiContextRef("source", source.id)),
    ...incoming.notes.map((note) => ({ ...aiContextRef("note", note.id), sourceId: note.sourceId })),
    ...collections.flatMap((collection) => collection.items.flatMap(questionAIContext)),
  ]);
  const receipt: BackupImportReceipt = {
    ok: true,
    kind: "backup-imported",
    collections: collections.map((c) => ({ id: c.id, title: c.title, itemCount: c.items.length })),
    sources: count(incoming.sources),
    notes: count(incoming.notes),
  };
  const expected = collections.map((c) => ({
    kind: "collection" as const,
    id: c.id,
    items: c.items.map((q) => ({ id: q.id, fingerprint: importedDraftFingerprint(q, BATCH) })),
  }));
  // Identical content already present: a safe retry, not an overlap.
  if (sameCollections(current, collections))
    return { workspace: current, batchId: BATCH, expected, receipt: { ...receipt, repeated: true } };
  const workspace = merge(current, incoming, { settings: false });
  return { workspace, batchId: BATCH, expected, receipt };
}

export function decodeBase64(text: unknown): Uint8Array {
  if (typeof text !== "string" || !text || text.length > 22 * 1024 * 1024 || !/^[A-Za-z0-9+/]+=*$/.test(text))
    throw new Error("Send the backup as base64 text of at most 16 MiB.");
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
