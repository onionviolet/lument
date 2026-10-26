import { useEffect, useRef } from "react";
import type { ChoiceItem } from "./assessment";

// Placement is one token=category pair per token. Visual position never determines scoring.
export default function CategorySort({ item, response, locked, onChange }: {
  item: ChoiceItem; response: string[]; locked: boolean; onChange: (next: string[]) => void;
}) {
  const selects = useRef<Record<string, HTMLSelectElement | null>>({});
  const focusToken = useRef<string | null>(null);
  useEffect(() => {
    if (focusToken.current) selects.current[focusToken.current]?.focus();
    focusToken.current = null;
  }, [response]);
  const category = (token: string) => response.find(x => x.startsWith(token + "="))?.split("=")[1] || "";
  const place = (token: string, target: string, focus = false) => {
    if (locked || !item.rows?.some(r => r.id === token) || (target && !item.options.some(o => o.id === target))) return;
    if (focus) focusToken.current = token;
    onChange([...response.filter(x => !x.startsWith(token + "=")), ...(target ? [token + "=" + target] : [])]);
  };
  const bucket = (target: string, title: string) => (
    <section key={`bucket:${target}`} className="category-bucket" aria-label={title}
      onDragOver={e => { if (!locked) e.preventDefault(); }}
      onDrop={e => {
        e.preventDefault();
        try {
          const data = JSON.parse(e.dataTransfer.getData("application/x-lumen-token"));
          if (data.item === item.id && typeof data.token === "string") place(data.token, target);
        } catch { /* External or stale drags are not answers. */ }
      }}>
      <h4>{title}</h4>
      <ul>
        {item.rows!.filter(r => category(r.id) === target).map(r => (
          <li key={r.id} className="category-token" draggable={!locked}
            onDragStart={e => {
              if (locked) { e.preventDefault(); return; }
              e.dataTransfer.setData("application/x-lumen-token", JSON.stringify({ item: item.id, token: r.id }));
              e.dataTransfer.effectAllowed = "move";
            }}>
            <span>{r.text}</span>
            <label>Category for {r.text}
              <select aria-label={`Category for ${r.text}`} disabled={locked} value={target}
                ref={el => { selects.current[r.id] = el; }}
                onChange={e => place(r.id, e.target.value, true)}>
                <option value="">Unplaced</option>
                {item.options.map(o => <option key={o.id} value={o.id}>{o.text}</option>)}
              </select>
            </label>
          </li>
        ))}
      </ul>
      {!item.rows!.some(r => category(r.id) === target) && <p className="muted">No tokens here.</p>}
    </section>
  );
  const placed = item.rows!.filter(r => category(r.id)).length;
  return <div className="category-sort">
    <p>Drag tokens into categories, or use each token’s category menu with keyboard or touch. Place every token once; categories can contain several tokens or be empty.</p>
    <p role="status" aria-live="polite">{placed} of {item.rows!.length} tokens placed. Move a token to Unplaced to clear it.</p>
    <div className="category-grid">{bucket("", "Unplaced tokens")}{item.options.map(o => bucket(o.id, o.text))}</div>
  </div>;
}
