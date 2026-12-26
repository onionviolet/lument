import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { ChoiceItem } from "./assessment";

// Persist the existing token=category answers. Pointer coordinates are transient UI only.
export default function CategorySort({
  item,
  response,
  locked,
  compact = false,
  onChange,
}: {
  item: ChoiceItem;
  response: string[];
  locked: boolean;
  compact?: boolean;
  onChange: (next: string[]) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    token: string;
    x: number;
    y: number;
  } | null>(null);
  const [undo, setUndo] = useState<string[] | null>(null);
  const [message, setMessage] = useState("");
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const selects = useRef<Record<string, HTMLSelectElement | null>>({});
  const focusAfterMove = useRef<{ token: string; select?: boolean } | null>(null);
  const lastMoved = useRef<string | null>(null);
  const point = useRef({ x: 0, y: 0 });
  const suppressClick = useRef(false);
  const gesture = useRef<{
    token: string;
    pointer: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  useEffect(() => {
    const next = focusAfterMove.current;
    if (next) (next.select ? selects : buttons).current[next.token]?.focus();
    focusAfterMove.current = null;
  }, [response]);
  useEffect(() => {
    setSelected(null);
    setOver(null);
    setPreview(null);
    setMessage("");
    setUndo(null);
    gesture.current = null;
  }, [item.id, locked]);
  const dragging = preview !== null;
  useEffect(() => {
    if (!dragging) return;
    let frame = 0;
    const scroll = () => {
      const { x, y } = point.current;
      const dy = y < 140 ? -12 : y > window.innerHeight - 100 ? 12 : 0;
      if (dy) {
        window.scrollBy(0, dy);
        setOver(
          document
            .elementFromPoint(x, y)
            ?.closest<HTMLElement>("[data-category-target]")?.dataset
            .categoryTarget ?? null,
        );
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [dragging]);
  const category = (token: string) =>
    response.find((x) => x.startsWith(token + "="))?.split("=")[1] || "";
  const title = (target: string) =>
    item.options.find((o) => o.id === target)?.text || "Unplaced tokens";
  const place = (token: string, target: string, fromSelect = false) => {
    if (
      locked ||
      !item.rows?.some((r) => r.id === token) ||
      (target && !item.options.some((o) => o.id === target))
    )
      return;
    const next = fromSelect && target
      ? item.rows!.find(row => row.id !== token && !category(row.id))
      : undefined;
    focusAfterMove.current = { token: next?.id ?? token, select: fromSelect };
    setUndo([...response]);
    lastMoved.current = token;
    setSelected(null);
    setMessage(
      `${item.rows.find((r) => r.id === token)!.text} moved to ${title(target)}.`,
    );
    onChange([
      ...response.filter((x) => !x.startsWith(token + "=")),
      ...(target ? [token + "=" + target] : []),
    ]);
  };
  const pick = (token: string) => {
    if (locked) return;
    setSelected((current) => (current === token ? null : token));
    setMessage("Choose a destination, or press Escape to cancel.");
  };
  const targetAt = (x: number, y: number) =>
    document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-category-target]")?.dataset.categoryTarget;
  const cancel = () => {
    const token = gesture.current?.token || selected;
    if (token) buttons.current[token]?.focus();
    if (gesture.current) suppressClick.current = true;
    gesture.current = null;
    setPreview(null);
    setOver(null);
    setSelected(null);
    setMessage("Move cancelled. Answers unchanged.");
  };
  const activate = (token: string, e: ReactMouseEvent<HTMLButtonElement>) => {
    if (suppressClick.current && e.detail > 0) {
      suppressClick.current = false;
      return;
    }
    suppressClick.current = false;
    pick(token);
  };
  const dragHandlers = (token: string) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (locked || e.button !== 0 || !e.isPrimary || gesture.current) return;
      suppressClick.current = false;
      gesture.current = {
        token,
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        moved: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const g = gesture.current;
      if (!g || locked || g.pointer !== e.pointerId) return;
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.moved = true;
      if (!g.moved) return;
      point.current = { x: e.clientX, y: e.clientY };
      setPreview({
        token: g.token,
        x: Math.min(e.clientX + 12, window.innerWidth - 160),
        y: Math.min(e.clientY + 12, window.innerHeight - 75),
      });
      setOver(targetAt(e.clientX, e.clientY) ?? null);
    },
    onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const g = gesture.current;
      if (g && g.pointer !== e.pointerId) return;
      gesture.current = null;
      setPreview(null);
      setOver(null);
      if (!g?.moved) return;
      e.preventDefault();
      suppressClick.current = true;
      const target = targetAt(e.clientX, e.clientY);
      if (target !== undefined) place(g.token, target);
      else {
        setSelected(null);
        setMessage("Outside the categories. Answer unchanged.");
      }
    },
    onPointerCancel: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (gesture.current?.pointer === e.pointerId) cancel();
    },
    onLostPointerCapture: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (gesture.current?.pointer === e.pointerId) cancel();
    },
  });
  const bucket = (target: string) => (
    <section
      key={`bucket:${target}`}
      className={`category-bucket${over === target ? " category-over" : ""}`}
      data-category-target={target}
      aria-label={title(target)}
      onClick={(e) => {
        if (
          selected &&
          !(e.target as Element).closest(
            "button, select, summary, label, .category-token",
          )
        )
          place(selected, target);
      }}
    >
      <div className="category-heading">
        <p>{title(target)}</p>
        <span>
          {item.rows!.filter((r) => category(r.id) === target).length}
        </span>
      </div>
      <button
        type="button"
        className="category-place"
        disabled={locked || !selected}
        aria-label={target ? `Place selected token in ${title(target)}` : "Return selected token to unplaced tokens"}
        onClick={() => selected && place(selected, target)}
      >
        {target ? "Place" : "Return"}
      </button>
      <ul>
        {item
          .rows!.filter((r) => category(r.id) === target)
          .map((r) => (
            <li
              key={r.id}
              className={`category-token${selected === r.id ? " category-selected" : ""}${preview?.token === r.id ? " category-dragging" : ""}`}
            >
              <div className="category-token-main">
                <button
                  type="button"
                  className="category-handle"
                  disabled={locked}
                  aria-label={`Drag ${r.text}, or select to place`}
                  onClick={(e) => activate(r.id, e)}
                  {...dragHandlers(r.id)}
                >
                  ⠿
                </button>
                <button
                  type="button"
                  className="category-pick"
                  disabled={locked}
                  aria-pressed={selected === r.id}
                  ref={(el) => {
                    buttons.current[r.id] = el;
                  }}
                  onClick={(e) => activate(r.id, e)}
                  {...dragHandlers(r.id)}
                >
                  {r.text}
                </button>
              </div>
              {!locked && (compact ? (
                <select className="category-inline-select" aria-label={`Category for ${r.text}`}
                  ref={element => { selects.current[r.id] = element; }}
                  value={target} onChange={e => place(r.id, e.target.value, true)}>
                  <option value="">Unplaced</option>
                  {item.options.map(option => <option key={option.id} value={option.id}>{option.text}</option>)}
                </select>
              ) : (
                <details className="category-menu">
                  <summary>Choose category</summary>
                  <label>
                    Category for {r.text}
                    <select
                      aria-label={`Category for ${r.text}`}
                      value={target}
                      onChange={(e) => place(r.id, e.target.value)}
                    >
                      <option value="">Unplaced</option>
                      {item.options.map(option => <option key={option.id} value={option.id}>{option.text}</option>)}
                    </select>
                  </label>
                </details>
              ))}
            </li>
          ))}
      </ul>
      {!item.rows!.some((r) => category(r.id) === target) && (
        <p className="muted category-empty">Drop a token here.</p>
      )}
    </section>
  );
  const instructions = locked ? "Your saved placements" :
    "Drag a token by its grip, or select a token and choose Place in a category. Categories can hold several tokens or be empty.";
  const placed = item.rows!.filter((r) => category(r.id)).length;
  return (
    <div
      className={compact ? "category-sort category-sort-compact" : "category-sort"}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        }
      }}
    >
      {!compact && <p>{instructions}</p>}
      <p className="category-progress">
        {placed} of {item.rows!.length} tokens placed.
      </p>
      <p role="status" aria-live="polite" className="category-status">
        {message || (!compact && (locked ? "Answers locked." : "Move to Unplaced tokens to clear an answer."))}
      </p>
      {!locked && undo && (
        <button
          type="button"
          onClick={() => {
            focusAfterMove.current = lastMoved.current ? { token: lastMoved.current } : null;
            onChange(undo);
            setUndo(null);
            setSelected(null);
            setMessage("Last move undone.");
          }}
        >
          Undo last move
        </button>
      )}
      {selected && !locked && (
        <div className="category-destinations" aria-label="Move selected token">
          <strong>
            Move {item.rows!.find((r) => r.id === selected)?.text} to:
          </strong>
          {[{ id: "", text: "Unplaced tokens" }, ...item.options].map((o) => (
            <button
              type="button"
              key={o.id}
              onClick={() => place(selected, o.id)}
            >
              {o.text}
            </button>
          ))}
          <button type="button" onClick={cancel}>
            Cancel move
          </button>
        </div>
      )}
      <div className="category-grid">
        {bucket("")}
        {item.options.map((o) => bucket(o.id))}
      </div>
      {compact && !locked && <details className="category-sort-help">
        <summary>How to sort</summary>
        <p>{instructions} Choose Unplaced to clear an answer.</p>
      </details>}
      {preview && (
        <div
          className="category-preview"
          aria-hidden="true"
          style={{ left: preview.x, top: preview.y }}
        >
          {item.rows!.find((r) => r.id === preview.token)?.text}
        </div>
      )}
    </div>
  );
}
