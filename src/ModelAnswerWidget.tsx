import { useEffect, useRef, useState } from "react";
import { MODEL_ANSWER_MAX, readModelState, suggestedMark, toggleModelPart, revealModelAnswer } from "./guide";
import { inline, type ModelAnswer } from "./study-sheet";
import { useFollowSaved } from "./typing";

/**
 * SG5 short answer: write an answer, reveal the model answer, tick the required parts the
 * answer covered, then mark yourself. The ticks only suggest a mark; `onMark` records whatever
 * the learner chooses. The model answer is not in the page until it is revealed.
 */
export function ModelAnswerWidget({
  id,
  model,
  draft,
  saved,
  onDraft,
  onState,
  onMark,
}: {
  id: string;
  model: ModelAnswer;
  /** The saved typed answer. */
  draft: string;
  /** The saved reveal flag and ticks. */
  saved: string[];
  onDraft: (text: string) => void;
  onState: (next: string[]) => void;
  onMark: (correct: boolean) => void;
}) {
  const st = readModelState(model, saved);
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
  const suggest = suggestedMark(model, st);
  return (
    <div className="guide-model">
      <label>
        Your answer to {id}
        <textarea
          rows={5}
          maxLength={MODEL_ANSWER_MAX}
          value={text}
          autoComplete="off"
          onChange={(e) => {
            dirty.current = true;
            setText(e.target.value);
          }}
          onBlur={flush}
        />
      </label>
      <p className="muted small">
        {text.length} of {MODEL_ANSWER_MAX} characters. Kept on this device as you type.
      </p>
      {!st.shown ? (
        <button
          type="button"
          onClick={() => {
            flush();
            onState(revealModelAnswer(model, saved));
            setFocusShown(true);
          }}
        >
          Reveal model answer for {id}
        </button>
      ) : (
        <div className="guide-model-shown" role="group" ref={shownRef} tabIndex={-1} aria-label={`Model answer for ${id}`}>
          <p className="small">
            <strong>Model answer</strong>
          </p>
          {model.text.split(/\n{2,}/).map((p, i) => (
            <p key={i} dangerouslySetInnerHTML={{ __html: inline(p) }} />
          ))}
          <fieldset className="guide-model-parts">
            <legend className="small">Required parts your answer covered</legend>
            {model.checklist.map((c, i) => (
              <label key={i} className="check guide-model-part">
                <input type="checkbox" checked={st.ticked.includes(i)} onChange={() => onState(toggleModelPart(model, saved, i))} />
                <span dangerouslySetInnerHTML={{ __html: inline(c) }} />
              </label>
            ))}
          </fieldset>
          <div className="row wrap">
            <span className="small">Mark yourself:</span>
            {[true, false].map((ok) => (
              <button key={String(ok)} type="button" onClick={() => onMark(ok)} aria-label={`${ok ? "I had it" : "I missed it"} for ${id}${ok === suggest ? ", suggested" : ""}`}>
                {ok ? "I had it" : "I missed it"}
              </button>
            ))}
          </div>
        </div>
      )}
      {/* Mounted before it has text, so the first message is announced. */}
      <p role="status" className="muted small guide-model-status">
        {st.shown ? `${st.ticked.length} of ${model.checklist.length} required parts ticked. Suggestion: ${suggest ? "I had it" : "I missed it"}. The mark is yours.` : ""}
      </p>
    </div>
  );
}
