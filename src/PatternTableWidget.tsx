import { useEffect, useRef, useState } from "react";
import { patternCellShown, readPatternState, revealPatternCell, showAllPattern, togglePatternColumn } from "./guide";
import type { PatternTable } from "./study-sheet";

/**
 * SG5 pattern table: hide a column, recall it, show cells one at a time. Self-recall only: it
 * records no attempt and no score. State is the saved widget entries; hidden text is not in
 * the page until the learner shows it.
 */
export function PatternTableWidget({
  id,
  table,
  saved,
  onChange,
}: {
  id: string;
  table: PatternTable;
  saved: string[];
  onChange: (next: string[]) => void;
}) {
  const st = readPatternState(table, saved);
  const [focus, setFocus] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    root.current?.querySelector<HTMLElement>(`[data-focus="${focus}"]`)?.focus();
    setFocus(null);
  }, [focus]);
  const hiddenLeft = st.hidden.length * table.rows.length - st.revealed.length;
  return (
    <div className="guide-pattern" ref={root}>
      <div className="quiz-table-wrap">
        <table className="quiz-table">
          {table.caption && <caption>{table.caption}</caption>}
          <thead>
            <tr>
              {table.head.map((h, ci) => (
                <th key={ci} scope="col">
                  <span className="guide-pattern-head">{h}</span>
                  <button
                    type="button"
                    className="quiet small"
                    data-focus={"c" + ci}
                    aria-pressed={st.hidden.includes(ci)}
                    aria-label={`Hide ${h}`}
                    onClick={() => onChange(togglePatternColumn(table, saved, ci))}
                  >
                    Hide
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) =>
                  patternCellShown(st, ri, ci) ? (
                    <td key={ci} data-label={table.head[ci]} data-focus={`${ri}:${ci}`} tabIndex={-1}>
                      {c}
                    </td>
                  ) : (
                    <td key={ci} data-label={table.head[ci]}>
                      <button
                        type="button"
                        className="small"
                        aria-label={`Show ${table.head[ci]}, row ${ri + 1} of ${id}`}
                        onClick={() => {
                          onChange(revealPatternCell(table, saved, ri, ci));
                          setFocus(`${ri}:${ci}`);
                        }}
                      >
                        Show
                      </button>
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row wrap">
        <button
          type="button"
          disabled={!st.hidden.length}
          onClick={() => {
            onChange(showAllPattern());
            setFocus("c0");
          }}
        >
          Show all of {id}
        </button>
        <span role="status" className="muted small">
          {st.hidden.length ? `${hiddenLeft} hidden cell${hiddenLeft === 1 ? "" : "s"} left to recall.` : "Every column is showing. Hide one to recall it."}
        </span>
      </div>
    </div>
  );
}
