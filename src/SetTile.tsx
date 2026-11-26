import { studyableCard } from "./engine";
import { ArrowRight, Star } from "lucide-react";
import type { SetData, Workspace } from "./model";
import { peeks } from "./today";
import { date } from "./ui-core";
import { readSetMode } from "./study-mode";

// One set in search results: favorite, open, and study in its last mode.
export function SetTile({
  w,
  set: s,
  open,
  favorite,
  study,
}: {
  w: Workspace;
  set: SetData;
  open: (s: SetData) => void;
  favorite: (s: SetData) => void;
  study: (s: SetData) => void;
}) {
  return (
    <article className="set-tile">
      <div className="row between">
        <span className="badge">{s.cards.length} cards</span>
        <button
          className="quiet icon"
          aria-label={`Favorite ${s.title}`}
          aria-pressed={s.favorite}
          onClick={() => favorite(s)}
        >
          <Star size={17} fill={s.favorite ? "currentColor" : "none"} />
        </button>
      </div>
      <button className="set-title-button" data-tip={peeks(w).set(s)} onClick={() => open(s)}>
        <h3>{s.title}</h3>
        {s.description && <p>{s.description}</p>}
      </button>
      <div className="row between tile-footer">
        <span className="muted small">{s.demo ? "Original demo" : "Edited " + date(s.updated)}</span>
        <button className="quiet" onClick={() => study(s)}>
          {s.cards.some(studyableCard) ? "Study · " + readSetMode(s.id) : "Finish set"} <ArrowRight size={16} />
        </button>
      </div>
    </article>
  );
}
