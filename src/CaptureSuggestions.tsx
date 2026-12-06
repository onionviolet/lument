import type { CaptureSuggestion } from "./capture-suggest";

// Suggestions the learner can apply or dismiss. Nothing here changes the capture
// until a button is pressed.
export function CaptureSuggestions({
  suggestions,
  apply,
  dismiss,
}: {
  suggestions: CaptureSuggestion[];
  apply: (s: CaptureSuggestion) => void;
  dismiss: (s: CaptureSuggestion) => void;
}) {
  return (
    <div className="capture-suggestions" role="group" aria-label="Suggestions" aria-live="polite">
      {suggestions.map((s) => {
        const name = s.kind === "course" ? `course suggestion ${s.code}` : `date ${s.label}`;
        return (
          <span className="suggest-chip" key={s.key}>
            <span className="suggest-text">{s.kind === "course" ? `Course: ${s.code}?` : `Date mentioned: ${s.label}`}</span>
            <button
              type="button"
              aria-label={s.kind === "course" ? `Apply ${name}` : `Add ${name} to note`}
              data-tip={s.kind === "course" ? `Sets Course to ${s.title}. You can change it after.` : "Adds a plain line with this date to the note. No reminder is set."}
              onClick={() => apply(s)}
            >
              {s.kind === "course" ? "Apply" : "Add to note"}
            </button>
            <button type="button" aria-label={`Dismiss ${name}`} onClick={() => dismiss(s)}>
              Dismiss
            </button>
          </span>
        );
      })}
    </div>
  );
}
