import type { InputHTMLAttributes } from "react";

export type CellState = "ok" | "miss" | "empty";

/** The state of each asked cell after a check: a blank cell that does not match is "empty", not "miss". */
export const cellStates = (entries: string[], cells: boolean[]): CellState[] => cells.map((ok, i) => (ok ? "ok" : entries[i].trim() === "" ? "empty" : "miss"));

const list = (xs: string[]) => (xs.length > 6 ? `${xs.slice(0, 6).join("; ")}; and ${xs.length - 6} more` : xs.join("; "));

/** The status line after a check: counts, then the failing cells by label, then the blank ones. */
export function cellResultMessage(labels: string[], states: CellState[]): string {
  if (states.every((s) => s === "ok")) return "Every cell matches the key.";
  const miss = labels.filter((_, i) => states[i] === "miss");
  const empty = labels.filter((_, i) => states[i] === "empty");
  return [
    `${miss.length + empty.length} of ${states.length} cells do not match yet.`,
    miss.length ? `Not matching: ${list(miss)}.` : "",
    empty.length ? `Left blank: ${list(empty)}.` : "",
    "They are marked with a border style and a word, not colour alone.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** One answer cell: the input, with `aria-invalid` and a written mark once the table was checked. */
export function ResultCell({ state, ...input }: { state: CellState | null } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <>
      <input {...input} aria-invalid={state === "miss" ? true : undefined} />
      {state && (
        <span className="guide-cell-mark" aria-hidden="true">
          {state === "ok" ? "✓ matches" : state === "empty" ? "blank" : "✗ not yet"}
        </span>
      )}
    </>
  );
}
