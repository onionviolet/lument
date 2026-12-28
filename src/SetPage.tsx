import { modes } from "./StudySetup";
import { useEffect, useState } from "react";
import {
  Star,
  Copy,
  Archive,
  Trash2,
  ChevronRight,
  RefreshCw,
  ArrowRight,
  Download,
  SlidersHorizontal,
} from "lucide-react";
import type { Workspace, SetData, Session, Mode, Page } from "./model";
import { ankiExport, ankiFileName } from "./anki-export";
import { saveFile } from "./storage";
import { ExportStatus, useExportBusy, useExportJob } from "./ExportStatus";
import { Rich, Empty } from "./ui";
import { studyableCard } from "./engine";
import { readSetMode, hasSetMode } from "./study-mode";
export default function SetPage({
  set,
  w,
  unfinished,
  setup,
  practice,
  go,
  resumeStudy,
  updateSet,
  duplicate,
  deleteSet,
  notify,
}: {
  set: SetData;
  w: Workspace;
  unfinished: Session[];
  setup: (m: Mode) => void;
  /** Starts at once, the way it was done last time. */
  practice: (m: Mode) => void;
  go: (p: Page) => void;
  resumeStudy: (session: Session) => void;
  updateSet: (s: SetData) => void;
  duplicate: (s: SetData) => void;
  deleteSet: (s: SetData) => void;
  notify: (message: string) => void;
}) {
  const ready = set.cards.some(studyableCard), mode = readSetMode(set.id);
  const ankiJob = useExportJob({ cancelledMessage: "Anki file save cancelled. Nothing was saved." });
  const ankiBusy = useExportBusy(ankiJob);
  useEffect(() => ankiJob.dismiss(), [ankiJob, set.id]);
  const exportAnki = () => {
    const out = ankiExport(set);
    if (!out.exported) {
      notify("Nothing to export: every card was skipped (images or empty sides).");
      return;
    }
    const note =
      (out.skipped.length ? ` ${out.skipped.length} skipped (images or empty sides).` : "") +
      " In Anki use File > Import; importing again updates the same notes.";
    return ankiJob.run(async (ctx) => {
      ctx.saving();
      try {
        const saved = await saveFile(ankiFileName(set), out.text, "text/plain");
        return saved === "saved"
          ? { kind: "done", message: `Anki file saved with ${out.exported} card${out.exported === 1 ? "" : "s"}.${note}` }
          : { kind: "cancelled", message: "Anki file save cancelled. Nothing was saved." };
      } catch (e) {
        return { kind: "failed", message: `The Anki file could not be saved: ${(e as Error).message}` };
      }
    });
  };
  return (
    <>
      <div className="page-top row between">
        <div>
          <span className="eyebrow">
            {set.cards.length} cards ·{" "}
            {set.demo ? "sample set" : "your set"}
          </span>
          <h1>{set.title}</h1>
          <p className="muted">{set.description}</p>
        </div>
        <button className={ready ? undefined : "primary"} onClick={() => go("editor")}>
          {ready ? "Edit set" : "Finish set"}
        </button>
      </div>
      {unfinished
        .filter((s) => s.setIds.includes(set.id))
        .map((s) => (
          <button
            className="resume-bar"
            key={s.id}
            onClick={() => resumeStudy(s)}
          >
            <RefreshCw size={20} />
            <div>
              <b>Resume {s.mode}</b>
              <p>
                {s.index + 1} / {s.questions.length} · exact session preserved
              </p>
            </div>
            <ArrowRight size={20} />
          </button>
        ))}
      {ready ? <section className="panel">
        <h2>Study this set</h2>
        <div className="row wrap set-start">
          <button className="primary" onClick={() => practice(mode)}>
            {mode === "Test" ? "Set up a test" : `Start ${mode.toLowerCase()}`}
          </button>
          <button className="quiet" data-tip="How many cards, which ones, and how they are asked" onClick={() => setup(mode)}><SlidersHorizontal size={16} aria-hidden /> Options</button>
        </div>
        <div className="mode-grid mode-row" role="group" aria-label="Study mode">
          {modes.map((m, i) => (
            <button key={m} aria-pressed={hasSetMode(set.id) && mode === m} onClick={() => practice(m)}>
              <span aria-hidden="true">{["▣", "✦", "✓", "✎", "♫", "⋈"][i]}</span>
              <b>{m}</b>
              <small>{({ Flashcards: "Flip and self-check", Learn: "Mixed recall practice", Test: "Choose it first, feedback at the end", Write: "Type your answer", Spell: "Listen and type", Match: "Pair terms and answers" })[m]}</small>
              <ChevronRight size={18} />
            </button>
          ))}
        </div>
      </section> : <p>Add a term and definition, or name a diagram marker, to start studying.</p>}
      <SetPreview set={set} />
      <div className="row wrap set-actions">
        <button onClick={() => updateSet({ ...set, favorite: !set.favorite })}>
          <Star size={16} />
          {set.favorite ? "Unfavorite" : "Favorite"}
        </button>
        <button onClick={() => duplicate(set)}>
          <Copy size={16} />
          Duplicate
        </button>
        {!set.demo && (
          <button aria-disabled={ankiBusy} onClick={() => !ankiBusy && void exportAnki()}>
            <Download size={16} />
            Export for Anki
          </button>
        )}
        <button onClick={() => updateSet({ ...set, archived: !set.archived })}>
          <Archive size={16} />
          {set.archived ? "Unarchive" : "Archive"}
        </button>
        <button className="danger" onClick={() => deleteSet(set)}>
          <Trash2 size={16} />
          Delete set
        </button>
      </div>
      <ExportStatus job={ankiJob} label="Anki file" onRetry={() => void exportAnki()} />
      <div className="row between section-heading">
        <h2>Cards in this set</h2>
        <span className="muted">
          Known reports are separate from checked responses.
        </span>
      </div>
      {set.cards.slice(0, 100).map((c, i) => {
        const r = w.reviews.find(
          (r) => r.cardId === c.id && r.revision === c.revision,
        );
        return (
          <article className="card-row panel" key={c.id}>
            <span className="muted">{i + 1}</span>
            <Rich text={c.term} image={c.termImage} />
            <Rich text={c.definition} image={c.definitionImage} hotspot={c.hotspot} />
            <div className="muted small">
              {r
                ? `${r.correct} checked correct · ${r.known} known reports · ${r.wrong} misses`
                : "Not reviewed"}
              {r && (
                <p>
                  {r.due <= Date.now()
                    ? "Due now"
                    : "Due " + new Date(r.due).toLocaleString()}
                  <br />
                  {r.streak
                    ? "Correct streak: " + r.streak
                    : "A miss returns sooner"}
                </p>
              )}
            </div>
          </article>
        );
      })}
      {set.cards.length > 100 && (
        <p className="muted">
          Showing the first 100 cards here. The editor pages through every card,
          and study sessions can include all of them.
        </p>
      )}
    </>
  );
}
function SetPreview({ set }: { set: SetData }) {
  const [index, si] = useState(0),
    [flip, sf] = useState(false);
  const card = set.cards[index];
  return card ? (
    <div className="set-preview">
      <button className="flashcard" onClick={() => sf(!flip)}>
        <span className="eyebrow">{flip ? "Answer" : "Prompt"}</span>
        {/* A diagram label is asked from the diagram side. */}
        {flip === !card.hotspot ? (
          <Rich text={card.definition} image={card.definitionImage} hotspot={card.hotspot} />
        ) : (
          <Rich text={card.term} image={card.termImage} />
        )}
        <span className="flip-hint">
          Click to flip · Start a mode to save practice
        </span>
      </button>
      <div className="row center">
        <button
          aria-label="Preview previous card"
          disabled={index === 0}
          onClick={() => {
            si((i) => i - 1);
            sf(false);
          }}
        >
          ←
        </button>
        <span>
          {index + 1} / {set.cards.length}
        </span>
        <button
          aria-label="Preview next card"
          disabled={index === set.cards.length - 1}
          onClick={() => {
            si((i) => i + 1);
            sf(false);
          }}
        >
          →
        </button>
      </div>
    </div>
  ) : (
    <Empty title="Add your first card" />
  );
}
