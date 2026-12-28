import { useRef } from "react";
import type { Source, SourceRevision } from "./model";

/** "Chapter 2.pdf, added Dec 28, 2026" and which one is in use, in place of an internal id. */
export function versionName(r: SourceRevision, source?: Source) {
  const when = new Date(r.created).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }), twins = source?.revisions.filter((x) => x.name === r.name && new Date(x.created).toDateString() === new Date(r.created).toDateString()) ?? [];
  return [r.name || "Untitled", `added ${when}${twins.length > 1 ? " at " + new Date(r.created).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" }) : ""}`, r.id === source?.current ? "newest" : ""].filter(Boolean).join(", ");
}

/** The reading itself, to pick the words from. What is selected in it becomes the passage, with its page when that is plain. */
export function PassagePicker({ text, pages, page, picked, pick }: {
  text: string;
  pages?: { number: number; text: string }[];
  page?: number;
  picked: string;
  pick: (words: string, page?: number) => void;
}) {
  const box = useRef<HTMLPreElement>(null), only = pages?.find((p) => p.number === page), shown = only?.text ?? text;
  function take() {
    const at = getSelection();
    if (!at || at.isCollapsed || !at.rangeCount || !box.current?.contains(at.getRangeAt(0).commonAncestorContainer)) return;
    const words = at.getRangeAt(0).toString().trim();
    if (!words || words === picked) return;
    const on = only ? [only] : pages?.filter((p) => p.text.includes(words)) ?? [];
    pick(words, on.length === 1 ? on[0].number : undefined);
  }
  return (
    <div className="passage-picker">
      <p className="small" id="passage-picker">Select the words your questions are about.</p>
      <pre ref={box} className="context-preview" tabIndex={0} role="region" aria-labelledby="passage-picker" onPointerUp={() => requestAnimationFrame(take)} onKeyUp={(e) => { if (e.shiftKey || e.key === "Shift" || e.key === "a") take(); }}>{shown}</pre>
    </div>
  );
}
