import { useEffect, useRef, useState, type RefObject } from "react";
import { HIGHLIGHT_MAX, NOTE_MAX } from "./assessment";

// A per-question note that saves while you type (after a short pause), on blur
// and when you leave the question. Mount it with key={itemId} so state never crosses questions.
export function NoteBox({
  itemId,
  value,
  save,
  label = "Your note",
}: {
  itemId: string;
  value: string;
  save: (text: string) => void;
  label?: string;
}) {
  const [text, setText] = useState(value);
  const timer = useRef(0);
  const latest = useRef({ text, value, save });
  latest.current = { text, value, save };
  const flush = () => {
    window.clearTimeout(timer.current);
    const { text, value, save } = latest.current;
    if (text !== value) save(text);
  };
  useEffect(() => flush, []);
  return (
    <label className="quiz-note-box">
      {label}
      <textarea
        aria-label={label}
        maxLength={NOTE_MAX}
        value={text}
        placeholder="Why you picked it, what to look up, a memory hook"
        onChange={(e) => {
          setText(e.target.value);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(flush, 600);
        }}
        onBlur={flush}
      />
    </label>
  );
}

// Highlighted passages are plain text stored with the run. The mark is drawn with
// the CSS Custom Highlight API where it exists; the list below always shows them.
const NAME = "quiz-mark";
export function useMarks(
  container: RefObject<HTMLElement | null>,
  texts: string[],
) {
  const key = texts.join("\u0000");
  useEffect(() => {
    const reg = (CSS as any).highlights as Map<string, unknown> | undefined;
    const el = container.current;
    if (!reg || typeof Highlight === "undefined" || !el) return;
    const chars: [Text, number][] = [];
    let flat = "";
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (
      let n = walk.nextNode() as Text | null;
      n;
      n = walk.nextNode() as Text | null
    )
      for (let i = 0; i < n.data.length; i++) {
        const space = /\s/.test(n.data[i]);
        if (space && flat.endsWith(" ")) continue;
        flat += space ? " " : n.data[i];
        chars.push([n, i]);
      }
    const ranges: Range[] = [];
    for (const t of texts) {
      const needle = t.replace(/\s+/g, " ").trim();
      const at = needle ? flat.indexOf(needle) : -1;
      if (at < 0) continue;
      const r = document.createRange();
      r.setStart(...chars[at]);
      const [endNode, endAt] = chars[at + needle.length - 1];
      r.setEnd(endNode, endAt + 1);
      ranges.push(r);
    }
    if (ranges.length) reg.set(NAME, new Highlight(...ranges));
    else reg.delete(NAME);
    return () => {
      reg.delete(NAME);
    };
  }, [key, container]);
}

// The current text selection, if it sits inside `container`.
export function selectedIn(container: HTMLElement | null) {
  const sel = window.getSelection();
  if (!container || !sel || sel.isCollapsed || !sel.rangeCount) return "";
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return "";
  return sel.toString().replace(/\s+/g, " ").trim().slice(0, HIGHLIGHT_MAX);
}
