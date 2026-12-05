import { useState } from "react";
import type { Workspace } from "./model";
import { Modal } from "./ui-core";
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
}) {
  const [query, sq] = useState("");
  const entries = [
    { kind: "Action", label: "Quick capture", run: capture },
    { kind: "Action", label: "Create set", run: createSet },
    { kind: "Action", label: "Question collections", run: questions },
    { kind: "Action", label: "Settings & backup", run: settings },
    ...w.courses.map((c) => ({
      kind: "Course",
      label: c.title,
      run: () => course(c.id),
    })),
    ...w.sets
      .filter((s) => !s.archived)
      .map((s) => ({ kind: "Set", label: s.title, run: () => set(s.id) })),
    ...w.sources.map((s) => ({
      kind: "Source",
      label: s.title,
      run: () => source(s.id),
    })),
    ...w.notes.map((n) => ({
      kind: "Note",
      label: n.title,
      run: () => note(n.id),
    })),
  ]
    .filter((e) =>
      (e.kind + " " + e.label).toLowerCase().includes(query.toLowerCase()),
    )
    .slice(0, 40);
  return (
    <Modal title="Go to saved work" close={close}>
      <label>
        Search commands and titles
        <input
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
            if (e.key === "Enter" && entries[0]) {
              close();
              entries[0].run();
            }
          }}
        />
      </label>
      <div className="command-results">
        {entries.map((e, i) => (
          <button
            key={e.kind + e.label + i}
            onClick={() => {
              close();
              e.run();
            }}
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
                  event.currentTarget.previousElementSibling as HTMLElement
                )?.focus();
              }
            }}
          >
            <span className="badge">{e.kind}</span>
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
