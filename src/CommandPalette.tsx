import { useRef, useState } from "react";
import type { Workspace } from "./model";
import { Modal } from "./ui-core";
import { paletteEntries, type PaletteEntry } from "./palette-entries";
export function CommandPalette({
  w,
  close,
  capture,
  createSet,
  course,
  set,
  source,
  note,
  questions,
  settings,
  artifact,
  collection,
  guide,
}: {
  w: Workspace;
  close: () => void;
  capture: () => void;
  createSet: () => void;
  course: (id: string) => void;
  set: (id: string) => void;
  source: (id: string) => void;
  note: (id: string) => void;
  questions: () => void;
  settings: () => void;
  artifact: (id: string) => void;
  collection: (id: string) => void;
  guide: (id: string) => void;
}) {
  const [query, sq] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const entries = paletteEntries(w, query);
  const run = (e: PaletteEntry) => {
    close();
    if (e.kind === "Action") {
      ({ capture, "create-set": createSet, questions, settings } as Record<string, () => void>)[e.id]();
    } else if (e.kind === "Course") course(e.id);
    else if (e.kind === "Set") set(e.id);
    else if (e.kind === "Source") source(e.id);
    else if (e.kind === "Note") note(e.id);
    else if (e.kind === "AI artifact") artifact(e.id);
    else if (e.kind === "Question collection") collection(e.id);
    else guide(e.id);
  };
  return (
    <Modal title="Go to saved work" close={close}>
      <label>
        Search commands and titles
        <input
          ref={input}
          value={query}
          onChange={(e) => sq(e.target.value)}
          placeholder="A course, note, source or action"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              document
                .querySelector<HTMLButtonElement>(".command-results button")
                ?.focus();
            }
            if (e.key === "Enter" && entries[0]) run(entries[0]);
          }}
        />
      </label>
      <div className="command-results">
        {entries.map((e, i) => (
          <button
            key={e.kind + e.id + i}
            onClick={() => run(e)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                (
                  event.currentTarget.nextElementSibling as HTMLElement
                )?.focus();
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                (
                  (event.currentTarget.previousElementSibling as HTMLElement | null) ?? input.current
                )?.focus();
              }
            }}
          >
            <span className="badge">{e.course ? `${e.kind} · ${e.course}` : e.kind}</span>
            {e.label}
            <span aria-hidden="true">↗</span>
          </button>
        ))}
        {!entries.length && (
          <p>
            No matching titles. Use workspace search to search inside material.
          </p>
        )}
      </div>
    </Modal>
  );
}
