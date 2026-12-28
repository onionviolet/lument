import { BookOpenText, ChartNoAxesColumn, GraduationCap, Layers, LayoutDashboard, ListChecks, NotebookText, Search, Sparkles, SquareArrowRight, StickyNote, type LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { Page, Workspace } from "./model";
import { Modal } from "./ui-core";
import { paletteActionPage, paletteEntries, type PaletteEntry, type PaletteKind } from "./palette-entries";
const icons: Record<PaletteKind, LucideIcon> = { Action: SquareArrowRight, Course: GraduationCap, Set: Layers, Source: BookOpenText, Note: StickyNote, "AI artifact": Sparkles, "Question collection": ListChecks, "Study guide": NotebookText, "Exam profile": ChartNoAxesColumn, Board: LayoutDashboard };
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
  page,
  rehearse,
  board,
  inside,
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
  page: (p: Page) => void;
  rehearse: (profileId: string) => void;
  board: (id?: string) => void;
  /** Looks inside readings, notes, cards and questions, not only at titles. */
  inside: (text: string) => void;
}) {
  const [query, sq] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const entries = paletteEntries(w, query);
  const run = (e: PaletteEntry) => {
    close();
    if (e.kind === "Action") {
      const target = paletteActionPage(e.id);
      if (target) page(target);
      else ({ capture, "create-set": createSet, questions, settings, boards: () => board() } as Record<string, () => void>)[e.id]();
    } else if (e.kind === "Course") course(e.id);
    else if (e.kind === "Set") set(e.id);
    else if (e.kind === "Source") source(e.id);
    else if (e.kind === "Note") note(e.id);
    else if (e.kind === "AI artifact") artifact(e.id);
    else if (e.kind === "Question collection") collection(e.id);
    else if (e.kind === "Exam profile") rehearse(e.id);
    else if (e.kind === "Board") board(e.id);
    else guide(e.id);
  };
  const text = query.trim();
  const move = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const to = event.key === "ArrowDown" ? event.currentTarget.nextElementSibling : event.key === "ArrowUp" ? event.currentTarget.previousElementSibling ?? input.current : null;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    (to as HTMLElement | null)?.focus();
  };
  return (
    <Modal title="Open" close={close} className="palette">
      <label>
        <span className="sr-only">Search commands and titles</span>
        <input
          ref={input}
          value={query}
          onChange={(e) => sq(e.target.value)}
          placeholder="A reading, board, set, course or action"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              document.querySelector<HTMLButtonElement>(".command-results button")?.focus();
            }
            if (e.key === "Enter") {
              if (entries[0]) run(entries[0]);
              else if (text) { close(); inside(text); }
            }
          }}
        />
      </label>
      <p id="palette-enter-hint" className="sr-only">
        Press Enter in the search box to open the first result.
      </p>
      <div className="command-results">
        {entries.map((e, i) => {
          const Icon = icons[e.kind];
          return <button key={e.kind + e.id + i} aria-describedby={i === 0 ? "palette-enter-hint" : undefined} data-enter-target={i === 0 || undefined} onClick={() => run(e)} onKeyDown={move}>
            <Icon size={14} aria-hidden /><span className="palette-name">{e.label}</span><small>{e.course ? `${e.kind} · ${e.course}` : e.kind}</small>
            {i === 0 && <kbd className="palette-enter" aria-hidden="true">Enter</kbd>}
          </button>;
        })}
        {text && <button className="palette-inside" onClick={() => { close(); inside(text); }} onKeyDown={move}><Search size={14} aria-hidden /><span className="palette-name">Look for “{text}” inside everything</span></button>}
      </div>
    </Modal>
  );
}
