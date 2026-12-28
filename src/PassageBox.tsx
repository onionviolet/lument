// The box beside words picked in a reading, as on a board: typing starts a note, Return keeps it.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { mark } from "./board/dom";
import type { Passage } from "./reading-passage";

export interface PassageAction { label: string; tip?: string; run: (passage: Passage) => void }
export default function PassageBox({ area, read, note, actions }: { area: RefObject<HTMLElement | null>; read: (range: Range) => Passage | undefined; note: (text: string, passage: Passage) => boolean; actions: (passage: Passage) => PassageAction[] }) {
  const [passage, setPassage] = useState<Passage>(), [text, setText] = useState(""), box = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null);
  const now = useRef({ read, text, passage });
  now.current = { read, text, passage };
  const close = () => { setPassage(undefined); setText(""); };
  const done = () => { getSelection()?.removeAllRanges(); close(); };
  useEffect(() => {
    let down = false, timer = 0;
    const take = () => {
      const s = getSelection(), root = area.current;
      if (box.current?.contains(document.activeElement)) return;
      const range = s && !s.isCollapsed && s.rangeCount ? s.getRangeAt(0) : undefined;
      const picked = range && root?.contains(s!.anchorNode) && root.contains(s!.focusNode) ? now.current.read(range.cloneRange()) : undefined;
      // Words you have started to write stay when you click elsewhere.
      if (picked) setPassage(picked); else if (!now.current.text.trim()) setPassage(undefined);
    };
    // It waits until the pointer is up, so it never sits in the way while you are still picking.
    const soon = (wait: number) => { clearTimeout(timer); timer = window.setTimeout(take, wait); };
    const press = (e: Event) => { if (!box.current?.contains(e.target as Node)) { down = true; clearTimeout(timer); } }, lift = () => { if (down) { down = false; soon(0); } }, change = () => { if (!down) soon(150); };
    const type = (e: KeyboardEvent) => {
      if (!now.current.passage || box.current?.contains(e.target as Node)) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); getSelection()?.removeAllRanges(); setPassage(undefined); setText(""); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.key === " " || (e.target as Element).closest("input, textarea, select, [contenteditable]")) return;
      e.stopPropagation();
      field.current?.focus({ preventScroll: true });
    };
    document.addEventListener("selectionchange", change);
    window.addEventListener("pointerdown", press, true); window.addEventListener("pointerup", lift, true); window.addEventListener("pointercancel", lift, true);
    window.addEventListener("keydown", type, true);
    return () => {
      clearTimeout(timer); document.removeEventListener("selectionchange", change);
      window.removeEventListener("pointerdown", press, true); window.removeEventListener("pointerup", lift, true); window.removeEventListener("pointercancel", lift, true);
      window.removeEventListener("keydown", type, true);
    };
  }, []);
  // The words stay marked while you write about them, when the selection itself is gone.
  useEffect(() => { if (!passage) return; mark("picked-words", [passage.range]); return () => mark("picked-words", []); }, [passage]);
  useLayoutEffect(() => { const el = field.current; if (el) { el.style.height = "0"; el.style.height = Math.min(180, el.scrollHeight + 2) + "px"; } }, [text, passage]);
  useLayoutEffect(() => {
    if (!passage) return;
    const place = () => {
      const el = box.current, at = passage.range.getBoundingClientRect();
      if (!el) return;
      // The page drew its text anew, for instance on another page of the reading.
      if (!passage.range.startContainer.isConnected) { if (!now.current.text.trim()) setPassage(undefined); return; }
      const { width, height } = el.getBoundingClientRect(), top = (document.querySelector(".trail")?.getBoundingClientRect().bottom ?? 0) + 8, below = at.bottom + 10, above = at.top - height - 10;
      el.style.left = Math.max(12, Math.min(innerWidth - width - 12, at.left)) + "px";
      el.style.top = Math.max(top, Math.min(innerHeight - height - 12, below + height > innerHeight - 12 && above > top ? above : below)) + "px";
    };
    place();
    window.addEventListener("scroll", place, true); window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
  }, [passage, text]);
  if (!passage) return null;
  const said = text.trim(), keep = () => { if (note(said, passage)) done(); };
  return <div ref={box} className="passage-box" role="dialog" aria-label="Write about these words">
    <textarea ref={field} rows={1} value={text} aria-label="Your note on these words" placeholder="Write a note about it" onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (text) setText(""); else done(); }
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && said) { e.preventDefault(); keep(); }
      }} />
    <div>{said ? <button className="primary" onClick={keep}>Keep note <kbd>↵</kbd></button>
      : actions(passage).map((a) => <button key={a.label} data-tip={a.tip} onClick={() => { a.run(passage); done(); }}>{a.label}</button>)}</div>
  </div>;
}
