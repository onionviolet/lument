import { useEffect, useId, useRef, useState } from "react";
import { checkPredictState, currentPredictCheck, gradePredict, predictDifference, readPredictState, revealPredict } from "./guide";
import { PREDICT_MAX, normalizeOutput, type PredictOutput } from "./study-sheet";
import { useFollowSaved } from "./typing";

const shownLine = (t: string | null) => (t === null ? "no line" : t === "" ? "an empty line" : t);

/**
 * SG5 predict the output: type what the code prints, then Check. The check compares the text with
 * the guide's key; Lumen never runs the code. A wrong check says only that it does not match. The
 * expected output and the first differing line appear only after the learner asks to see the
 * answer; the expected output is not in the page until then.
 */
export function PredictOutputWidget({
  id,
  predict,
  draft,
  saved,
  onDraft,
  onSave,
  onCheck,
}: {
  id: string;
  predict: PredictOutput;
  /** The saved typed output. */
  draft: string;
  /** The saved last check and reveal flag. */
  saved: string[];
  /** Typing: saves the text alone. */
  onDraft: (text: string) => void;
  /** Reveal: saves the text and the state in one write. */
  onSave: (text: string, state: string[]) => void;
  /** Check: saves the text and the state and records the keyed attempt, after a reveal as assisted. */
  onCheck: (text: string, state: string[], correct: boolean, assisted: boolean) => void;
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
  const st = readPredictState(saved);
  const check = currentPredictCheck(predict, st, text);
  const stale = st.checked !== null && check === null;
  const diff = st.shown ? predictDifference(predict, text) : null;
  const hintId = useId();
  const typed = normalizeOutput(text).trim() !== "";
  return (
    <div className="guide-predict">
      <label>
        Your predicted output for {id}
        <textarea
          className="guide-output"
          rows={4}
          maxLength={PREDICT_MAX}
          value={text}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          wrap="off"
          onChange={(e) => {
            dirty.current = true;
            setText(e.target.value);
          }}
          onBlur={flush}
        />
      </label>
      <p className="muted small">
        {text.length} of {PREDICT_MAX} characters. Kept on this device as you type. Type exactly what is printed; line ends and spaces at the end of a line are ignored.
      </p>
      <div className="row wrap">
        <button
          type="button"
          disabled={!typed}
          aria-describedby={typed ? undefined : hintId}
          onClick={() => {
            dirty.current = false;
            onCheck(text, checkPredictState(saved, text), gradePredict(predict, text).correct, st.shown);
          }}
        >
          Check prediction for {id}
        </button>
        {!st.shown && (
          <button
            type="button"
            onClick={() => {
              dirty.current = false;
              onSave(text, revealPredict(saved));
              setFocusShown(true);
            }}
          >
            Show the answer for {id}
          </button>
        )}
      </div>
      {!typed && (
        <p id={hintId} className="muted small guide-predict-hint">
          Type your output to turn on Check prediction.
        </p>
      )}
      <p role="status" className={`small ${check === null ? "muted" : check ? "feedback good" : "feedback wrong"}`}>
        {check === null
          ? stale
            ? "Your output changed since the last check. Check prediction again."
            : ""
          : check
            ? "Matches the guide's key. Lumen compared your text with the key and did not run the code."
            : `Does not match the guide's key yet. Edit and check again${st.shown ? "" : ", or show the answer"}.`}
      </p>
      {st.shown && (
        <div className="guide-predict-shown" role="group" ref={shownRef} tabIndex={-1} aria-label={`Expected output for ${id}`}>
          <p className="small">
            <strong>Expected output</strong> (the guide's {predict.key} key; Lumen did not run the code)
          </p>
          <pre className="guide-output-key" tabIndex={0} role="region" aria-label={`Expected output text for ${id}`}>
            {normalizeOutput(predict.expected)}
          </pre>
          <p className="small">
            {!typed ? (
              "Type your output to compare it line by line."
            ) : diff ? (
              <>
                <strong>First difference: line {diff.line}.</strong> Expected <code>{shownLine(diff.expected)}</code>. You typed <code>{shownLine(diff.got)}</code>.
              </>
            ) : (
              "Your output matches the expected output line by line."
            )}
          </p>
        </div>
      )}
    </div>
  );
}
