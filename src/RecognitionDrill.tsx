import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Workspace } from "./model";
import { Rich } from "./ui";
import type { SavedStudyFile, StudyFileRevision } from "./study-files";
import {
  deckTypes, itemFor, nextType, parseRecognitionDeck, recordDrillAttempt, standings, unitOfType,
  type DrillItem, type RecognitionDeck, type SessionEntry, type TypeStanding,
} from "./recognition-drill";

type Change = (change: (current: Workspace) => Workspace) => void;

const MINUTE = 60_000;
export function dueText(s: TypeStanding | undefined, now: number) {
  if (!s || !s.tries) return "Not tried";
  const wait = s.due - now;
  if (wait <= 0) return "Due now";
  if (wait < 60 * MINUTE) return `In ${Math.ceil(wait / MINUTE)} min`;
  if (wait < 36 * 60 * MINUTE) return `In ${Math.round(wait / (60 * MINUTE))} h`;
  return `In ${Math.round(wait / (24 * 60 * MINUTE))} days`;
}

// Keys that belong to the focused control: typing, links, disclosure rows and buttons keep their own Enter.
const ownsKeys = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || !!target.closest("a, summary, button, input, select, textarea"));

/** A short summary of a deck for a pending import preview. */
export function RecognitionDeckSummary({ deck }: { deck: RecognitionDeck }) {
  const types = deckTypes(deck);
  return (
    <section className="panel" aria-label="Recognition drill">
      <h3>{deck.title}</h3>
      <p className="muted small">
        Recognition drill · {deck.units.length} {deck.units.length === 1 ? "unit" : "units"} · {types.length} question types
        {types.some((t) => t.type.generator) ? ` · ${types.filter((t) => t.type.generator).length} with fresh numbers` : ""}
        {deck.source ? ` · Source: ${deck.source.label}` : ""}
      </p>
      <ul>
        {deck.units.map((u) => <li key={u.id}>{u.title}: {u.types.map((t) => t.name).join(", ")}</li>)}
      </ul>
    </section>
  );
}

/**
 * Read a stem, name its question type and method, then see the cue, the steps and the worked
 * answer. Each answer is stored as a raw attempt; missed types come back sooner.
 */
export function RecognitionDrill({ file, revision, w, record }: {
  file: SavedStudyFile; revision: StudyFileRevision; w: Workspace;
  /** An answer is learning history: it clears Undo rather than being undoable. */
  record: Change;
}) {
  const deck = useMemo(() => parseRecognitionDeck(revision.body), [revision.body]);
  const attempts = w.drillAttempts || [];
  const [scope, setScope] = useState("");
  const [fresh, setFresh] = useState(false);
  const [session, setSession] = useState<SessionEntry[]>([]);
  const [current, setCurrent] = useState<{ typeId: string; item: DrillItem } | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const stemRef = useRef<HTMLHeadingElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const now = Date.now();
  const stand = useMemo(() => standings(deck, attempts, file.id), [deck, attempts, file.id]);
  const scoped = deck.units.filter((u) => !scope || u.id === scope);
  const canGenerate = scoped.some((u) => u.types.some((t) => t.generator));
  const typeName = (id: string) => deckTypes(deck).find((t) => t.type.id === id)?.type.name ?? id;

  // Revisions and units change what can be asked; start the sitting over.
  useEffect(() => { setCurrent(null); setChosen(null); setSession([]); }, [revision.id, scope]);

  function pick(history: SessionEntry[]) {
    try {
      const typeId = nextType(deck, stand, Date.now(), history, Math.random, scope || undefined);
      const type = deckTypes(deck).find((t) => t.type.id === typeId)!.type;
      const seed = Math.floor(Math.random() * 0xffffffff);
      setCurrent({ typeId, item: itemFor(type, attempts, file.id, fresh && canGenerate, seed) });
      setChosen(null);
      setError("");
    } catch (reason) { setError((reason as Error).message); }
  }

  function choose(typeId: string) {
    if (!current || chosen) return;
    try {
      record((cur) => recordDrillAttempt(cur, {
        fileId: file.id, revisionId: revision.id, typeId: current.typeId, chosenTypeId: typeId, time: Date.now(), item: current.item.ref,
      }));
    } catch (reason) { setError((reason as Error).message); return; }
    setChosen(typeId);
    setSession((s) => [...s, { typeId: current.typeId, correct: typeId === current.typeId }]);
  }

  // After React commits: a new stem focuses its heading, an answer focuses its feedback.
  useEffect(() => {
    if (current) (chosen ? feedbackRef : stemRef).current?.focus();
  }, [current, chosen]);

  const unit = current ? unitOfType(deck, current.typeId) : undefined;
  const options = unit?.types ?? [];

  // Scoped to the drill: focus sits on the stem heading after a pick and on the feedback after a choice.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!current || event.metaKey || event.ctrlKey || event.altKey) return;
    if (!chosen && /^[1-9]$/.test(event.key) && options[+event.key - 1] &&
        !(event.target instanceof HTMLElement && event.target.closest("input, select, textarea"))) {
      event.preventDefault();
      choose(options[+event.key - 1].id);
    } else if (chosen && event.key === "Enter" && !ownsKeys(event.target)) {
      event.preventDefault();
      pick(session);
    }
  };

  const right = session.filter((e) => e.correct).length;
  const answer = current && chosen ? deckTypes(deck).find((t) => t.type.id === current.typeId)!.type : undefined;
  const picked = chosen && chosen !== current?.typeId ? deckTypes(deck).find((t) => t.type.id === chosen)?.type : undefined;
  const weakest = [...stand.values()].filter((s) => s.misses > 0 && scoped.some((u) => u.types.some((t) => t.id === s.typeId)))
    .sort((a, b) => b.misses - a.misses).slice(0, 3);

  return (
    <section className="panel recognition-drill" aria-label="Recognition drill" onKeyDown={onKeyDown}>
      <h3>{deck.title}</h3>
      <p className="muted small">
        Name the question type and method from the stem, then check the cue and worked answer.
        {deck.source ? ` Source: ${deck.source.label}.` : ""}
      </p>
      <div className="row wrap">
        <label>
          Unit
          <select value={scope} onChange={(event) => setScope(event.target.value)}>
            <option value="">All units</option>
            {deck.units.map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}
          </select>
        </label>
        <label className="check" data-tip={canGenerate ? undefined : "No question type in this unit has a number generator."}>
          <input type="checkbox" checked={fresh && canGenerate} disabled={!canGenerate}
            onChange={(event) => setFresh(event.target.checked)} />
          Fresh numbers where available
        </label>
        {!current && <button className="primary" onClick={() => pick(session)}>Start recognition drill</button>}
      </div>
      {weakest.length > 0 && !current && (
        <p className="small">Most missed: {weakest.map((s) => `${typeName(s.typeId)} (${s.misses})`).join(", ")}.</p>
      )}

      {current && unit && (
        <div className="recognition-item">
          <p className="muted small">{unit.title} · {session.length} answered, {right} recognized this sitting</p>
          <h4 ref={stemRef} tabIndex={-1}>Which method fits this question?</h4>
          <div className="panel"><Rich text={current.item.stem} /></div>
          <div className="choices" role="group" aria-label={`Methods in ${unit.title}`}>
            {options.map((t, i) => (
              <button key={t.id} className={"choice" + (chosen === t.id ? " selected" : "")}
                disabled={!!chosen} aria-pressed={chosen === t.id} onClick={() => choose(t.id)}>
                <span aria-hidden="true">{i + 1}</span>{t.name}
              </button>
            ))}
          </div>
          {answer && (
            <div ref={feedbackRef} tabIndex={-1} role="status" className={"feedback " + (picked ? "wrong" : "good")}>
              <h3>{picked ? `This is ${answer.name}. You chose ${picked.name}.` : `Correct: ${answer.name}.`}</h3>
              <p><strong>Cue to notice:</strong> {answer.cues.join("; ")}.</p>
              {picked && <p><strong>{picked.name} fits when:</strong> {picked.cues.join("; ")}.</p>}
              <p><strong>Method:</strong> {answer.method}</p>
              <ol>{answer.steps.map((s, i) => <li key={i}><Rich text={s} /></li>)}</ol>
              {current.item.steps.length > 0 && (
                <>
                  <p><strong>Worked with these numbers</strong></p>
                  <ol>{current.item.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
                </>
              )}
              <div className="recognition-answer"><strong>Answer:</strong> <Rich text={current.item.answer} /></div>
              <button className="primary" onClick={() => pick(session)}>Next stem</button>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}

      <details>
        <summary>Standing by question type</summary>
        <table>
          <thead><tr><th>Unit</th><th>Question type</th><th>Tries</th><th>Misses</th><th>Often mistaken for</th><th>Next</th></tr></thead>
          <tbody>
            {scoped.flatMap((u) => u.types.map((t) => {
              const s = stand.get(t.id);
              return (
                <tr key={t.id}>
                  <td>{u.title}</td><td>{t.name}</td><td>{s?.tries ?? 0}</td><td>{s?.misses ?? 0}</td>
                  <td>{s?.confusedWith ? typeName(s.confusedWith) : ""}</td><td>{dueText(s, now)}</td>
                </tr>
              );
            }))}
          </tbody>
        </table>
      </details>
      <details>
        <summary>Methods and cues{scope ? " in this unit" : ""}</summary>
        {scoped.map((u) => (
          <div key={u.id}>
            <h4>{u.title}</h4>
            <dl>
              {u.types.map((t) => (
                <div key={t.id}>
                  <dt><strong>{t.name}</strong></dt>
                  <dd>Cue: {t.cues.join("; ")}. Method: {t.method}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </details>
    </section>
  );
}
