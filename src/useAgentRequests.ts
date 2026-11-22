import { handleReadingRequest, readingRequestKinds, type ReadingLocation } from "./agent-reading";
import type { ReadingImport } from "./reading-intake";
import { useEffect, useRef } from "react";
import { handleRequest, readDone, writeDone, type Receipt } from "./agent-requests";
import { readSet } from "./db";
import type { SetData, Workspace } from "./model";

// Drain desktop agent requests once the workspace has loaded, one at a time, and
// answer each with a receipt the shell writes beside the request file.
export function useAgentRequests(
  w: Workspace | null,
  // Must not leave an undo snapshot that predates the new set.
  addSet: (set: SetData) => void,
  notify: (message: string) => void,
  queueReading: (draft: ReadingImport) => void,
  openReading: (location: ReadingLocation) => boolean,
) {
  const latest = useRef(w);
  latest.current = w;
  const chain = useRef(Promise.resolve());
  const callbacks = useRef({ queueReading, openReading });
  callbacks.current = { queueReading, openReading };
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
            sets: () => latest.current?.sets ?? [],
            add: addSet,
            saved: savedSet,
            done,
          });
          writeDone(done);
          if (receipt.ok && receipt.kind === "set-created" && !receipt.repeated)
            notify(`Added “${receipt.title}” with ${receipt.cardCount} cards from an agent request.`);
          if (!receipt.ok) notify(`Agent request refused: ${receipt.error}`);
          await deliver(id, receipt);
        }
      }).catch((error) => notify(`Agent request failed: ${String(error)}`));
    };
    const stop = requests.onRequest(drain);
    drain();
    return stop;
  }, [loaded]);
}

async function savedSet(id: string): Promise<SetData | undefined> {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const set = await readSet(id);
    if (set) return set;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}
