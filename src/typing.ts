// Some boxes keep what is typed for a moment before they hand it to the library.
import { useEffect, useRef, useState } from "react";

/** Hands in what is still being typed. Every such box does that when it is left, so this leaves it and comes straight back. */
export function handInTyping() {
  const at = globalThis.document?.activeElement as HTMLElement | null | undefined;
  at?.blur?.();
  at?.focus?.({ preventScroll: true });
}

/** The text of a box that is saved a moment after typing stops, when the box is left and when it goes away. */
export function useKeptText(saved: string, keep: (text: string) => void) {
  const [text, setText] = useState(saved), typed = useRef(false), handedIn = useRef(false), latest = useRef({ text, keep });
  latest.current = { text, keep };
  const flush = () => { if (!typed.current) return; typed.current = false; latest.current.keep(latest.current.text); };
  useEffect(() => { if (!typed.current) return; const t = setTimeout(flush, 400); return () => clearTimeout(t); }, [text]);
  useEffect(() => () => flush(), []);
  useFollowSaved(saved, text, () => { if (!handedIn.current) setText(saved); });
  return {
    text, flush,
    type: (next: string) => { typed.current = true; handedIn.current = false; setText(next); },
    /** The text was used, such as checked, so there is no draft left. It still shows until the box is opened again. */
    use: () => { typed.current = false; handedIn.current = true; },
  };
}

/**
 * Keeps a box in step with what is saved, such as after an Undo. Words that haven't been handed in yet stay.
 * `follow` gets the saved text when the box still shows what was saved before.
 */
export function useFollowSaved(saved: string, shown: string, follow: () => void) {
  const before = useRef(saved);
  useEffect(() => {
    const was = before.current;
    before.current = saved;
    if (was !== saved && shown === was) follow();
  }, [saved]);
}
