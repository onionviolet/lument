import { useEffect, useRef, useState } from "react";
import { TRANSLATION_MAX, checkTranslationState, currentCheck, readTranslationState, revealTranslation, suggestedTranslationMark, translationResponse } from "./guide";
import type { TranslationBox } from "./study-sheet";
import { useFollowSaved } from "./typing";

/**
 * SG5 translation box: type a translation, check that each required pattern appears (found or not
 * found, by label), reveal the model translation if the guide has one, then mark yourself. The
 * check only suggests a mark and never judges meaning; `onMark` records whatever the learner
 * chooses. The model translation is not in the page until it is revealed, and the pattern tokens
 * are never shown here.
 */
export function TranslationBoxWidget({
  id,
  box,
  draft,
  saved,
  onDraft,
  onSave,
  onMark,
}: {
  id: string;
  box: TranslationBox;
  /** The saved typed translation. */
  draft: string;
  /** The saved last check and reveal flag. */
  saved: string[];
  /** Typing: saves the text alone. */
  onDraft: (text: string) => void;
  /** Check or reveal: saves the text and the state in one write, so neither overwrites the other. */
  onSave: (text: string, state: string[]) => void;
  /** The learner's own mark, with the pattern results as the attempt's response. */
  onMark: (correct: boolean, response: string[]) => void;
}) {
  const [text, setText] = useState(draft);
  useFollowSaved(draft, text, () => setText(draft));
  const dirty = useRef(false);
  const latest = useRef({ text, onDraft });
  latest.current = { text, onDraft };
  const flush = () => {
    if (!dirty.current) return;
    dirty.current = false;
    latest.current.onDraft(latest.current.text);
  };
  // Save a moment after typing stops, on leaving the box, and when the block goes away.
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(flush, 400);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => () => flush(), []);
  const shownRef = useRef<HTMLDivElement>(null);
  const [focusShown, setFocusShown] = useState(false);
  useEffect(() => {
    if (focusShown) shownRef.current?.focus();
    setFocusShown(false);
  }, [focusShown]);
  const st = readTranslationState(box, saved);
  const check = currentCheck(box, st, text);
  const suggest = suggestedTranslationMark(check);
  const stale = st.checked !== null && check === null;
  const canMark = box.model !== undefined ? st.shown : check !== null;
  const found = check ? check.filter(Boolean).length : 0;
  const save = (state: string[]) => {
    dirty.current = false;
    onSave(text, state);
  };
  return (
    <div className="guide-translation">
      <p className="small">
        <strong>Translate{box.from ? ` (${box.from}${box.to ? ` to ${box.to}` : ""})` : ""}</strong>
      </p>
      <p className="guide-translation-source" lang={box.from}>
        {box.source}
      </p>
      <p className="small">Your translation should use:</p>
      <ul className="guide-translation-required">
        {box.required.map((r, i) => (
          <li key={i}>
            {check && (
              <span className={check[i] ? "guide-translation-found" : "guide-translation-missing"}>
                <span aria-hidden="true">{check[i] ? "✓ " : "✗ "}</span>
                {check[i] ? "Found" : "Not found"}:{" "}
              </span>
            )}
            {r.label}
          </li>
        ))}
      </ul>
      <label>
        Your translation of {id}
        <textarea
          rows={3}
          lang={box.to}
          maxLength={TRANSLATION_MAX}
          value={text}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => {
            dirty.current = true;
            setText(e.target.value);
          }}
          onBlur={flush}
        />
      </label>
      <p className="muted small">
        {text.length} of {TRANSLATION_MAX} characters. Kept on this device as you type.
      </p>
      <div className="row wrap">
        <button type="button" onClick={() => save(checkTranslationState(box, saved, text))}>
          Check pattern for {id}
        </button>
        {box.model !== undefined && !st.shown && (
          <button
            type="button"
            onClick={() => {
              save(revealTranslation(box, saved));
              setFocusShown(true);
            }}
          >
            Reveal model translation for {id}
          </button>
        )}
      </div>
      <p role="status" className="muted small">
        {check
          ? `${found} of ${box.required.length} required patterns found.${suggest !== null ? ` Suggestion: ${suggest ? "I had it" : "I missed it"}.` : ""} Lumen checks the pattern, not the meaning. The mark is yours.`
          : stale
            ? "Your translation changed since the last check. Check pattern again."
            : ""}
      </p>
      {st.shown && box.model !== undefined && (
        <div className="guide-model-shown" role="group" ref={shownRef} tabIndex={-1} aria-label={`Model translation for ${id}`}>
          <p className="small">
            <strong>Model translation</strong>
          </p>
          <p className="guide-translation-model" lang={box.to}>
            {box.model}
          </p>
        </div>
      )}
      {canMark && (
        <div className="row wrap">
          <span className="small">Mark yourself:</span>
          {[true, false].map((ok) => (
            <button
              key={String(ok)}
              type="button"
              onClick={() => onMark(ok, translationResponse(box, check))}
              aria-label={`${ok ? "I had it" : "I missed it"} for ${id}${ok === suggest ? ", suggested" : ""}`}
            >
              {ok ? "I had it" : "I missed it"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
