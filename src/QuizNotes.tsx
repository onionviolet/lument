import { useFollowSaved } from "./typing";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { HIGHLIGHT_MAX, MARK_OFFSETS_MAX, MARK_STEM_MAX, NOTE_MAX, type ItemMarkOffsets, type MarkOffset } from "./assessment";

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
  useFollowSaved(value, text, () => setText(value));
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

type PassageStyle = "highlights" | "underlines";
type PassagePatch = { highlights?: string[]; underlines?: string[]; markOffsets?: ItemMarkOffsets };
export type PassageSelection = MarkOffset & { stemLength: number };
const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

export function passageEntries(texts: string[], offsets?: MarkOffset[]): (MarkOffset | { text: string; start?: undefined })[] {
  return texts.flatMap((text) => {
    const positioned = offsets?.filter((entry) => entry.text === text) || [];
    return positioned.length ? positioned : [{ text }];
  });
}
export function validPassagePosition(stem: string, entry: MarkOffset, offsets: ItemMarkOffsets) {
  return !!entry.text && offsets.stemLength === stem.length && Number.isSafeInteger(entry.start) && entry.start >= 0 &&
    entry.start + entry.text.length <= stem.length &&
    stem.slice(entry.start, entry.start + entry.text.length) === entry.text;
}
export function passageSelection(stem: string, start: number, end: number): PassageSelection | undefined {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end > stem.length || start >= end) return;
  const part = stem.slice(start, end), trimmed = part.trim();
  if (!trimmed) return;
  return { text: trimmed.slice(0, HIGHLIGHT_MAX), start: start + part.indexOf(trimmed), stemLength: stem.length };
}
export function markPassage(style: PassageStyle, texts: string[], offsets: ItemMarkOffsets | undefined,
  selection: PassageSelection, stem: string): PassagePatch {
  const { text, start } = selection;
  if (selection.stemLength !== stem.length || stem.slice(start, start + text.length) !== text)
    throw new Error("The selected passage changed. Select the question text again.");
  const nextTexts = [...new Set([...texts, text])];
  const repeated = stem.indexOf(text) !== stem.lastIndexOf(text);
  if (!repeated) return { [style]: nextTexts };
  if (stem.length > MARK_STEM_MAX) throw new Error("This question is too long to save an exact repeated passage position. Select a unique longer phrase.");
  if (offsets && offsets.stemLength !== stem.length)
    throw new Error("Saved passage positions no longer match this question. Remove the positioned marks before adding a repeated phrase.");
  const positions = [...(offsets?.[style] || [])];
  // Retain a legacy first-match mark when adding another occurrence of it.
  if (texts.includes(text) && !positions.some((entry) => entry.text === text))
    positions.push({ text, start: stem.indexOf(text) });
  if (!positions.some((entry) => entry.text === text && entry.start === start)) positions.push({ text, start });
  if (positions.length > MARK_OFFSETS_MAX) throw new Error("This marking style has 200 positioned passages. Remove a passage before adding another.");
  return { [style]: nextTexts, markOffsets: { ...offsets, stemLength: stem.length, [style]: positions } };
}
export function unmarkPassage(style: PassageStyle, texts: string[], offsets: ItemMarkOffsets | undefined,
  entry: { text: string; start?: number }): PassagePatch {
  if (entry.start === undefined) return { [style]: texts.filter((text) => text !== entry.text) };
  const positions = (offsets?.[style] || []).filter((position) => position.text !== entry.text || position.start !== entry.start);
  const remaining = positions.some((position) => position.text === entry.text);
  return { [style]: remaining ? texts : texts.filter((text) => text !== entry.text),
    markOffsets: { ...offsets!, [style]: positions } };
}

function flatStem(container: HTMLElement) {
  const chars: [Text, number][] = [];
  let text = "";
  const walk = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    for (let i = 0; i < node.data.length; i++) {
      const space = /\s/.test(node.data[i]);
      if (space && (!text || text.endsWith(" "))) continue;
      text += space ? " " : node.data[i];
      chars.push([node, i]);
    }
  }
  if (text.endsWith(" ")) { text = text.slice(0, -1); chars.pop(); }
  return { text, chars };
}

// Saved passage lists also provide a visible fallback in engines without CSS
// Highlights. Removing one style never changes the other, even on the same text.
export function SavedMarks({ highlights, underlines, offsets, save }: {
  highlights: string[]; underlines: string[]; offsets?: ItemMarkOffsets; save: (patch: PassagePatch) => void;
}) {
  return <>{(["highlights", "underlines"] as const).map((style) => {
    const texts = style === "highlights" ? highlights : underlines;
    const noun = style === "highlights" ? "highlight" : "underline";
    return texts.length > 0 && <div className="quiz-mark-group" role="group"
      aria-label={style === "highlights" ? "Highlighted passages" : "Underlined passages"} key={style}>
      <strong>{style === "highlights" ? "Highlighted:" : "Underlined:"}</strong>
      {passageEntries(texts, offsets?.[style]).map((entry) => <span className="quiz-mark-chip" key={`${entry.text}\u0000${entry.start ?? "legacy"}`}>
        {style === "highlights" ? <mark>{entry.text}</mark> : <u className="quiz-underline">{entry.text}</u>}
        {entry.start !== undefined && <span className="muted small">position {entry.start + 1}</span>}
        <button type="button" aria-label={`Remove ${noun}: ${entry.text}${entry.start === undefined ? "" : ` (position ${entry.start + 1})`}`}
          onClick={() => save(unmarkPassage(style, texts, offsets, entry))}>×</button>
      </span>)}
    </div>;
  })}</>;
}

export function QuizMarkControls({ owner, container, highlights, underlines, offsets, save, error }: {
  owner: string; container: RefObject<HTMLElement | null>; highlights: string[]; underlines: string[];
  offsets?: ItemMarkOffsets; save: (patch: PassagePatch) => void; error: (message: string) => void;
}) {
  const [stem, setStem] = useState("");
  const keyboardSelection = useRef<PassageSelection | undefined>(undefined);
  const controls = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setStem(container.current ? flatStem(container.current).text : "");
    keyboardSelection.current = undefined;
  }, [owner, container]);
  const characters = useMemo(() => typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(stem) : undefined, [stem]);
  // Chromium suppresses caret movement in read-only textareas on Windows.
  function moveCaret(event: KeyboardEvent<HTMLTextAreaElement>) {
    const { key, shiftKey } = event;
    if (event.altKey || event.nativeEvent.isComposing || !["Home", "End", "ArrowLeft", "ArrowRight"].includes(key)) return;
    if ((event.ctrlKey || event.metaKey) && key.startsWith("Arrow")) return;
    const field = event.currentTarget;
    const { selectionStart: start, selectionEnd: end } = field;
    const backward = field.selectionDirection === "backward";
    const anchor = backward ? end : start;
    const focus = backward ? start : end;
    let next: number;
    if (key === "Home") next = 0;
    else if (key === "End") next = stem.length;
    else if (!shiftKey && start !== end) next = key === "ArrowLeft" ? start : end;
    else if (key === "ArrowLeft") next = characters?.containing(focus - 1)?.index ?? Math.max(0, focus - 1);
    else next = Math.min(stem.length, focus + (characters?.containing(focus)?.segment.length ?? 1));
    const fixed = shiftKey ? anchor : next;
    event.preventDefault();
    field.setSelectionRange(Math.min(fixed, next), Math.max(fixed, next), next < fixed ? "backward" : "forward");
    keyboardSelection.current = passageSelection(stem, field.selectionStart, field.selectionEnd);
  }
  function add(style: PassageStyle) {
    const selection = keyboardSelection.current || selectedPassageIn(container.current);
    const currentStem = container.current ? flatStem(container.current).text : "";
    if (!selection) return error("Select some of the question text first.");
    const texts = style === "highlights" ? highlights : underlines;
    try { save(markPassage(style, texts, offsets, selection, currentStem)); }
    catch (caught) { error((caught as Error).message); }
  }
  return <div ref={controls} className="quiz-mark-controls" onBlur={(event) => {
    if (!controls.current?.contains(event.relatedTarget)) keyboardSelection.current = undefined;
  }}>
    <details className="quiz-mark-selection">
      <summary>Select passage with keyboard</summary>
      <label>Question text for marking
        <textarea readOnly rows={3} value={stem} onKeyDown={moveCaret} onSelect={(event) => {
          const field = event.currentTarget;
          keyboardSelection.current = passageSelection(field.value, field.selectionStart, field.selectionEnd);
        }} />
      </label>
      <p className="muted small">Select text in this read-only copy with Shift and the arrow keys, then Tab to a marking button.</p>
    </details>
    <div className="row wrap quiz-marks">
      <button type="button" onPointerDown={(event) => event.preventDefault()} onClick={() => add("highlights")}>Highlight selected text</button>
      <button type="button" onPointerDown={(event) => event.preventDefault()} onClick={() => add("underlines")}>Underline selected text</button>
    </div>
    {stem && offsets && [...(offsets.highlights || []), ...(offsets.underlines || [])].some((entry) => !validPassagePosition(stem, entry, offsets)) &&
      <p className="muted small" role="status">Some saved passage positions no longer match this question. They are listed below but are not painted on different text.</p>}
    <SavedMarks highlights={highlights} underlines={underlines} offsets={offsets} save={save} />
  </div>;
}

// Both styles are drawn independently; the saved lists above always remain
// available. Owner identity rebuilds ranges on navigation even for equal texts.
export function useMarks(
  container: RefObject<HTMLElement | null>,
  texts: string[],
  underlines: string[] = [],
  owner = "",
  offsets?: ItemMarkOffsets,
) {
  const key = texts.join("\u0000");
  const underlineKey = underlines.join("\u0000");
  const offsetKey = JSON.stringify(offsets);
  useEffect(() => {
    const reg = typeof CSS === "undefined" ? undefined : (CSS as any).highlights as Map<string, unknown> | undefined;
    const el = container.current;
    if (!reg || typeof Highlight === "undefined" || !el) return;
    const { text: flat, chars } = flatStem(el);
    function rangesFor(passages: string[], positioned?: MarkOffset[]) {
      const ranges: Range[] = [];
      for (const entry of passageEntries(passages, positioned)) {
        const needle = normalize(entry.text);
        const at = entry.start === undefined ? (needle ? flat.indexOf(needle) : -1)
          : offsets && validPassagePosition(flat, entry as MarkOffset, offsets) ? entry.start : -1;
        if (at < 0) continue;
        const r = document.createRange();
        r.setStart(...chars[at]);
        const [endNode, endAt] = chars[at + needle.length - 1];
        r.setEnd(endNode, endAt + 1);
        ranges.push(r);
      }
      return ranges;
    }
    for (const [name, passages, positioned] of [["quiz-mark", texts, offsets?.highlights], ["quiz-underline", underlines, offsets?.underlines]] as const) {
      const ranges = rangesFor(passages, positioned);
      if (ranges.length) reg.set(name, new Highlight(...ranges));
      else reg.delete(name);
    }
    return () => {
      reg.delete("quiz-mark");
      reg.delete("quiz-underline");
    };
  }, [key, underlineKey, offsetKey, owner, container]);
}

// The current text selection, if it sits inside `container`.
export function selectedPassageIn(container: HTMLElement | null): PassageSelection | undefined {
  const sel = window.getSelection();
  if (!container || !sel || sel.isCollapsed || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return;
  const { text, chars } = flatStem(container);
  let start = -1, end = -1;
  chars.forEach(([node, at], i) => {
    if (range.comparePoint(node, at) === 0 && range.comparePoint(node, at + 1) === 0) {
      if (start < 0) start = i;
      end = i + 1;
    }
  });
  return passageSelection(text, start, end);
}
export const selectedIn = (container: HTMLElement | null) => selectedPassageIn(container)?.text || "";
