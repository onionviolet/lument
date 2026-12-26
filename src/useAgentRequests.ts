import { aiContextRef, aiPolicyReason, checkAgentRequestPolicy } from "./ai-policy";
import { requireJobAccess } from "./agent-sources";
import { handleReadingRequest, readingRequestKinds, type ReadingLocation } from "./agent-reading";
import { handleStudyFileRequest, studyFileRequestKinds } from "./agent-study-files";
import type { ReadingImport } from "./reading-intake";
import { useEffect, useRef } from "react";
import { handleRequest, readDone, writeDone, type Receipt } from "./agent-requests";
import { putBlobs, readQuestionRecords, readSet, storageMode } from "./db";
import { inlineMedia, readBackup } from "./backup";
import { decodeBase64, prepareBackupImport, summarizeCollections, type BackupImportReceipt } from "./agent-backup-import";
import { prepareQuestionDraftImport, questionDraftImportSaved, type PreparedQuestionImport, type QuestionDraftReceipt } from "./agent-question-drafts";
import { handleQuestionDraftRead, questionDraftReadKinds, prepareQuestionCorrection, type QuestionCorrectionReceipt } from "./agent-question-corrections";
import type { SetData, Workspace } from "./model";
import { handleSourceRequest, sourceRequestKinds } from "./agent-sources";

// Drain desktop agent requests once the workspace has loaded, one at a time, and
// answer each with a receipt the shell writes beside the request file.
export function useAgentRequests(
  w: Workspace | null,
  // Must not leave an undo snapshot that predates the new set.
  changeWorkspace: (change: (current: Workspace) => Workspace) => void,
  notify: (message: string) => void,
  queueReading: (draft: ReadingImport) => void,
  openReading: (location: ReadingLocation) => boolean,
) {
  const latest = useRef(w);
  latest.current = w;
  const chain = useRef(Promise.resolve());
  const callbacks = useRef({ queueReading, openReading, changeWorkspace, notify });
  callbacks.current = { queueReading, openReading, changeWorkspace, notify };
  const loaded = !!w;
  useEffect(() => {
    const requests = window.lumenDesktop?.requests;
    if (!requests || !loaded) return;
    const done = readDone();
    const deliver: typeof requests.receipt = async (id, receipt) => {
      // A caller can time out and remove its temporary directory during extraction.
      // Keep draining other requests; committed reading receipts remain queryable.
      await requests.receipt(id, receipt).catch(() => {});
    };
    const drain = () => {
      chain.current = chain.current.then(async () => {
        for (const raw of await requests.take()) {
          const id = (raw as { id?: unknown })?.id;
          if (typeof id !== "string") continue;
          const request = raw as Record<string, unknown>;
          const workspace = latest.current;
          try {
            if (!workspace) throw new Error("The workspace is unavailable.");
            checkAgentRequestPolicy(workspace, request);
            const cached = done.get(id);
            if (cached?.ok) {
              if ("setId" in cached) requireJobAccess(workspace, { setId: cached.setId, collectionIds: [] });
              if ("collectionId" in cached) requireJobAccess(workspace, { collectionIds: [cached.collectionId] });
              if ("collections" in cached && Array.isArray(cached.collections))
                requireJobAccess(workspace, { collectionIds: cached.collections.map(c => c.id) });
            }
            if (request.kind === "check-agent-access") {
              if (request.jobRefs !== undefined) requireJobAccess(workspace, request.jobRefs);
              await deliver(id, { ok: true, kind: "agent-access" });
              continue;
            }
          } catch (error) {
            await deliver(id, { ok: false, error: (error as Error).message });
            continue;
          }
          if (studyFileRequestKinds.some((kind) => kind === request.kind)) {
            try {
              await deliver(id, await handleStudyFileRequest(request, {
                workspace: latest.current,
                change: callbacks.current.changeWorkspace,
                notify: callbacks.current.notify,
              }));
            } catch (error) { await deliver(id, { ok: false, error: (error as Error).message }); }
            continue;
          }
          if (questionDraftReadKinds.some((kind) => kind === request.kind)) {
            try { await deliver(id, handleQuestionDraftRead(request, latest.current)); }
            catch (error) { await deliver(id, { ok: false, error: (error as Error).message }); }
            continue;
          }
          if (request.kind === "list-collections") {
            await deliver(id, { ok: true, kind: "collections", collections: summarizeCollections({
              ...workspace,
              questionCollections: workspace.questionCollections?.filter(collection => {
                try { requireJobAccess(workspace, { collectionIds: [collection.id] }); return true; }
                catch { return false; }
              }),
            }) });
            continue;
          }
          if (request.kind === "import-backup") {
            const repeat = done.get(id);
            if (repeat) { await deliver(id, repeat.ok ? { ...repeat, repeated: true } as Receipt : repeat); continue; }
            try {
              if (Object.keys(request).some((key) => !["version", "id", "kind", "backup", "name", "courseId"].includes(key)))
                throw new Error("Unknown backup import fields.");
              const read = await readBackup(new Blob([decodeBase64(request.backup)]));
              const incoming = storageMode() === "v1" ? await inlineMedia(read.workspace, read.blobs) : read.workspace;
              checkAgentRequestPolicy(latest.current ?? workspace, request);
              // Media first: content-addressed, so an interrupted import leaves only unused files.
              if (storageMode() === "v2") await putBlobs(read.blobs);
              const prepared = await new Promise<PreparedQuestionImport<BackupImportReceipt>>((resolve, reject) => {
                callbacks.current.changeWorkspace((current) => {
                  try {
                    checkAgentRequestPolicy(current, request);
                    const next = prepareBackupImport(current, incoming);
                    resolve(next);
                    return next.workspace;
                  }
                  catch (error) { reject(error); return current; }
                });
              });
              if (!await savedQuestionImport(prepared))
                throw new Error("The imported collections could not be confirmed in storage. Retry the same request ID after checking Lumen.");
              done.set(id, prepared.receipt as unknown as Receipt);
              writeDone(done);
              if (!prepared.receipt.repeated)
                callbacks.current.notify(`Added ${prepared.receipt.collections.length} question collections (${prepared.receipt.collections.reduce((n, c) => n + c.itemCount, 0)} questions) from an agent request.`);
              await deliver(id, prepared.receipt);
            } catch (error) {
              callbacks.current.notify(`Agent backup import refused: ${(error as Error).message}`);
              await deliver(id, { ok: false, error: (error as Error).message });
            }
            continue;
          }
          if (sourceRequestKinds.some((kind) => kind === request.kind)) {
            try { await deliver(id, handleSourceRequest(request, latest.current)); }
            catch (error) { await deliver(id, { ok: false, error: (error as Error).message }); }
            continue;
          }
          if (readingRequestKinds.some((kind) => kind === request.kind)) {
            try {
              const receipt = await handleReadingRequest(request, {
                workspace: () => latest.current,
                queue: (draft) => callbacks.current.queueReading(draft),
                open: (location) => callbacks.current.openReading(location),
              });
              await deliver(id, receipt);
            } catch (error) {
              await deliver(id, { ok: false, error: (error as Error).message });
            }
            continue;
          }
          const receipt: Receipt = await handleRequest(raw, {
            sets: () => {
              const current = latest.current ?? workspace;
              return current.sets.filter((set) => !aiPolicyReason(current, [aiContextRef("card", set.id)]));
            },
            mutate: (change) => new Promise<SetData>((resolve, reject) => {
              callbacks.current.changeWorkspace((current) => {
                try {
                  checkAgentRequestPolicy(current, request);
                  const next = change(current.sets);
                  resolve(next.set);
                  return next.sets === current.sets ? current : { ...current, sets: next.sets };
                } catch (error) {
                  reject(error);
                  return current;
                }
              });
            }),
            saved: savedSet,
            importQuestions: (draft, courseId) => new Promise<PreparedQuestionImport>((resolve, reject) => {
              callbacks.current.changeWorkspace((current) => {
                try {
                  const prepared = prepareQuestionDraftImport(current, draft, Date.now(), courseId);
                  resolve(prepared);
                  return prepared.workspace;
                } catch (error) { reject(error); return current; }
              });
            }),
            savedQuestions: savedQuestionImport,
            correctQuestion: (input) => new Promise<PreparedQuestionImport<QuestionCorrectionReceipt>>((resolve, reject) => {
              callbacks.current.changeWorkspace((current) => {
                try {
                  const prepared = prepareQuestionCorrection(current, input);
                  resolve(prepared);
                  return prepared.workspace;
                } catch (error) { reject(error); return current; }
              });
            }),
            done,
          });
          writeDone(done);
          if (receipt.ok && receipt.kind === "set-created" && !receipt.repeated)
            callbacks.current.notify(`Added “${receipt.title}” with ${receipt.cardCount} cards from an agent request.`);
          if (receipt.ok && receipt.kind === "set-updated" && !receipt.repeated)
            callbacks.current.notify(`Updated “${receipt.title}” with ${receipt.addedCardCount} new cards from an agent request.`);
          if (receipt.ok && receipt.kind === "question-draft-imported" && !receipt.repeated)
            callbacks.current.notify(`Added ${receipt.added} questions to “${receipt.title}” as unreviewed drafts from an agent request.`);
          if (receipt.ok && receipt.kind === "question-draft-corrected" && !receipt.repeated)
            callbacks.current.notify(`Corrected one unreviewed question in “${receipt.title}” from an agent request.`);
          if (!receipt.ok) callbacks.current.notify(`Agent request refused: ${receipt.error}`);
          await deliver(id, receipt);
        }
      }).catch((error) => notify(`Agent request failed: ${String(error)}`));
    };
    const stop = requests.onRequest(drain);
    drain();
    return stop;
  }, [loaded]);
}

async function savedSet(id: string, matches: (set: SetData) => boolean): Promise<SetData | undefined> {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const set = await readSet(id);
    if (set && matches(set)) return set;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}
async function savedQuestionImport(prepared: PreparedQuestionImport<QuestionDraftReceipt | QuestionCorrectionReceipt | BackupImportReceipt>): Promise<boolean> {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (questionDraftImportSaved(prepared, await readQuestionRecords(prepared.expected))) return true;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}
