import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check, Repeat2, X } from "lucide-react";
import CategorySort from "../CategorySort";
import { blankFor } from "../assessment";
import { FORMATS } from "../formats";
import { Rich } from "../ui";
import { manuscript, vocabularyEvidence, type FileSession, type Revision, type Sorting, type SortSession, type Vocabulary, type VocabularySession } from "./course-file";
import { matchesMeaning, observe, tally, type Item, type Progress, type Result } from "./lesson";

function OriginalSource({ revision, citation, assist }: { revision: Revision; citation: string; assist: () => void }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [filename, target] = citation.split("#");
  const source = open ? manuscript(revision.sources[filename]) : undefined;

  useEffect(() => {
    const reader = dialog.current;
    if (!open || !reader) return;
    reader.showModal();
    const heading = reader.querySelector<HTMLElement>("#rehearsal-source-" + target);
    if (heading) {
      const header = reader.querySelector("header");
      reader.scrollTop += heading.getBoundingClientRect().top - reader.getBoundingClientRect().top -
        (header?.getBoundingClientRect().height ?? 0) - 12;
      heading.focus({ preventScroll: true });
    }
    return () => { if (reader.open) reader.close(); };
  }, [open, target, revision.id]);

  function close() {
    dialog.current?.close();
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  return <>
    <button ref={button} aria-haspopup="dialog" onClick={() => { assist(); setOpen(true); }}><BookOpen size={17} aria-hidden /> Original source</button>
    {source && <dialog className="rehearsal-reader" role="dialog" ref={dialog} aria-labelledby="rehearsal-source-title"
      onCancel={event => { event.preventDefault(); close(); }}>
      <header>
        <h2 id="rehearsal-source-title">{source.title}</h2>
        <button onClick={close}><X size={17} aria-hidden /> Back to study</button>
      </header>
      <article aria-label="Full original lesson">
        <Rich text={source.intro} />
        {source.sections.map(section => <section key={section.id} data-current={section.id === target}>
          <h3 tabIndex={-1} id={"rehearsal-source-" + section.id}>{section.title}</h3>
          <Rich text={section.body} />
        </section>)}
      </article>
    </dialog>}
  </>;
}

export function VocabularyStudy({ lesson, session, revision, change }: {
  lesson: Vocabulary; session: VocabularySession; revision: Revision; change: (session: FileSession) => void;
}) {
  const progress = session.progress;
  const items = new Map(lesson.items.map(item => [item.id, item]));
  const order = progress.repeat ?? progress.order;
  const index = order.indexOf(progress.current);
  const item = items.get(progress.current)!;
  const keyFor = (word: Item) => vocabularyEvidence(word, revision);
  const totals = tally(lesson, progress, keyFor);
  const record = (progress: Progress, word: Item, result: Result | "seen") => observe(progress, word, result, keyFor(word));
  const recall = progress.mode === "recall";
  const showing = !recall || !!progress.result;
  const marked = progress.again.includes(item.id);
  const first = !recall && !totals.seen.has(item.id);
  const apply = (state: Progress, draft = session.draft, assisted = session.assisted) =>
    change({ ...session, progress: state, draft, assisted });

  useEffect(() => {
    if (first) apply(record(progress, item, "seen"));
  }, [first, item.id, session.lesson]);

  function go(id: string, state = progress) {
    const next = { ...state, current: id, result: null };
    apply(next.mode === "skim" ? record(next, items.get(id)!, "seen") : next, "", false);
  }

  function step(direction: number) {
    const next = order[index + direction];
    if (next) go(next);
  }

  function toggleRepeat() {
    if (progress.repeat) go(item.id, { ...progress, repeat: null });
    else {
      const repeat = progress.order.filter(id => progress.again.includes(id));
      if (repeat.length) go(repeat[0], { ...progress, repeat });
    }
  }

  function check(event: FormEvent) {
    event.preventDefault();
    if (showing || !session.draft.trim()) return;
    const result = session.assisted ? "assisted" : matchesMeaning(item, session.draft) ? "match" : "miss";
    apply(record(progress, item, result), "", false);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
          document.querySelector("dialog[open]") ||
          (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]"))) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        step(event.key === "ArrowLeft" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return <>
    <div className="rehearsal-layout">
      <div className="rehearsal-stage">
        <section className="rehearsal-card" aria-label="Current item">
          <div className="rehearsal-card-bar">
            <p>{progress.repeat && "Repeat · "}{recall ? "Recall meaning" : "Skim"} <span>{index + 1} / {order.length}</span></p>
            <OriginalSource revision={revision} citation={item.source} assist={() => {
              if (!showing && !session.assisted) apply(record(progress, item, "seen"), session.draft, true);
            }} />
          </div>
          <div className="rehearsal-cue" aria-live="polite" aria-atomic="true">
            <h2 lang="zh-Hans">{item.hanzi}</h2><p lang="zh-Latn-pinyin">{item.pinyin}</p>
          </div>
          {showing ? <div className="rehearsal-answer">
            {progress.result && <p className="rehearsal-result" role="status">
              {progress.result === "match" ? "Matched before reveal" : progress.result === "miss" ?
                "Didn’t match the lesson’s accepted wording" : "Answer revealed · assisted"}
            </p>}
            <p className="rehearsal-meaning">{item.meaning}</p>
            <p className="rehearsal-example"><span lang="zh-Hans">{item.example}</span> {item.exampleMeaning}</p>
          </div> : <form className="rehearsal-form" onSubmit={check}>
            <label htmlFor="rehearsal-meaning">What does this mean here?</label>
            {session.assisted && <p className="rehearsal-result">Source opened · this check will be assisted</p>}
            <div>
              <input id="rehearsal-meaning" value={session.draft} onChange={event => apply(progress, event.target.value)}
                autoComplete="off" maxLength={160} />
              <button className="rehearsal-primary" disabled={!session.draft.trim()}>Check meaning</button>
              <button type="button" onClick={() => apply(record(progress, item, "assisted"), "", false)}>Reveal answer</button>
            </div>
          </form>}
        </section>
        <nav className="rehearsal-controls" aria-label="Move through items">
          <button data-keys="←" disabled={index <= 0} onClick={() => step(-1)}><ArrowLeft size={17} aria-hidden /> Previous</button>
          {!progress.repeat && <button className="rehearsal-mark" aria-pressed={marked} onClick={() => apply({
            ...progress, again: marked ? progress.again.filter(id => id !== item.id) : [...progress.again, item.id],
          })}><Repeat2 size={17} aria-hidden /> Mark for repeat</button>}
          <button data-keys="→" className="rehearsal-primary" disabled={index >= order.length - 1} onClick={() => step(1)}>Next <ArrowRight size={17} aria-hidden /></button>
        </nav>
        <div className="rehearsal-options">
          <button className="rehearsal-secondary" onClick={() => go(item.id, { ...progress, mode: recall ? "skim" : "recall" })}>
            {recall ? "Back to skim" : "Recall meaning"}
          </button>
          {(progress.repeat || progress.again.length > 0) && <button className="rehearsal-secondary" onClick={toggleRepeat}>
            <Repeat2 size={17} aria-hidden /> {progress.repeat ? "Back to all items" : `Repeat marked (${progress.again.length})`}
          </button>}
        </div>
      </div>
      <aside className="rehearsal-list" aria-labelledby="rehearsal-list-heading">
        <h2 id="rehearsal-list-heading">{progress.repeat ? "Repeat queue" : "Lesson order"}</h2>
        <ol>
          {order.map((id, position) => <li key={id}>
            <button aria-current={id === item.id ? "step" : undefined} onClick={() => id !== item.id && go(id)}>
              <span className="rehearsal-index" aria-hidden>{String(position + 1).padStart(2, "0")}</span>
              <span lang="zh-Hans">{items.get(id)!.hanzi}</span>
              {progress.again.includes(id) ? <Repeat2 size={16} aria-label="Marked for repeat" /> :
                totals.seen.has(id) && <Check size={16} aria-label="Seen" />}
            </button>
          </li>)}
        </ol>
      </aside>
    </div>
    <section className="rehearsal-progress" aria-label="Lesson progress">
      <span><b>{totals.seen.size} of {lesson.items.length}</b> seen</span>
      {totals.attempted > 0 && <span><b>{totals.matched} of {totals.attempted}</b> unaided matches</span>}
      {totals.assisted > 0 && <span><b>{totals.assisted}</b> {totals.assisted === 1 ? "assisted reveal" : "assisted reveals"}</span>}
    </section>
  </>;
}

function entries(placements: Record<string, string>) {
  return Object.entries(placements).map(([token, category]) => token + "=" + category);
}

function WorkedSort({ lesson, variant, choose }: {
  lesson: Sorting;
  variant: Sorting["variants"][number];
  choose: (id: string) => void;
}) {
  const tokens = useRef(new Map<string, HTMLLIElement>());
  const from = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    for (const [id, old] of from.current) {
      const token = tokens.current.get(id);
      if (!token) continue;
      const next = token.getBoundingClientRect();
      token.animate([{ transform: `translate(${old.x - next.x}px, ${old.y - next.y}px)` },
        { transform: "translate(0, 0)" }], { duration: 200, easing: "ease-out" });
    }
    from.current.clear();
  }, [variant.id]);

  function chooseVariant(next: Sorting["variants"][number]) {
    if (variant.id === next.id) return;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const [id, token] of tokens.current) {
        if (variant.placements[id] !== next.placements[id]) from.current.set(id, token.getBoundingClientRect());
      }
    }
    choose(next.id);
  }

  return <>
    <div className="rehearsal-variants" role="group" aria-label="Worked variants">
      {lesson.variants.map(example => <button key={example.id} aria-pressed={example.id === variant.id}
        onClick={() => chooseVariant(example)}>{example.label}</button>)}
    </div>
    <div className="rehearsal-bins" aria-label="Worked placements">
      {lesson.categories.map(category => <section key={category.id} aria-label={category.label}>
        <h3>{category.label}</h3>
        <ul>{variant.tokens.filter(token => variant.placements[token.id] === category.id)
          .map(token => <li key={token.id} ref={element => {
            if (element) tokens.current.set(token.id, element);
            else tokens.current.delete(token.id);
          }}>{token.label}</li>)}</ul>
      </section>)}
    </div>
    <p role="status">{variant.reason}</p>
  </>;
}

export function SortStudy({ lesson, session, revision, change }: {
  lesson: Sorting; session: SortSession; revision: Revision; change: (session: FileSession) => void;
}) {
  const worked = session.phase === "worked";
  const checked = session.phase === "checked";
  const variant = lesson.variants.find(entry => entry.id === session.variant)!;
  const challenge = lesson.challenge;
  const source = { id: lesson.source, revision: revision.id, title: lesson.title, excerpt: lesson.prompt };
  const item = {
    ...blankFor("category-sort", source), id: challenge.id, prompt: challenge.prompt,
    options: lesson.categories.map(entry => ({ id: entry.id, text: entry.label, rationale: "" })),
    rows: challenge.tokens.map(entry => ({ id: entry.id, text: entry.label, rationale: "" })),
    key: entries(challenge.placements),
  };
  const complete = FORMATS["category-sort"].complete(item, entries(session.placements));
  const shown = session.exposed.includes(variant.id);
  const attempt = checked ? session.attempts.at(-1) : undefined;
  const unaided = session.attempts.filter(attempt => attempt.result !== "assisted");
  const supported = session.attempts.length - unaided.length;

  useEffect(() => {
    if (worked && !shown) change({ ...session, exposed: [...session.exposed, variant.id] });
  }, [worked, shown, variant.id]);

  function check() {
    if (!complete || checked) return;
    const matched = FORMATS["category-sort"].grade(item, entries(session.placements));
    const result = session.assisted ? "assisted" : matched ? "match" : "miss";
    change({ ...session, phase: "checked", attempts: [...session.attempts,
      { result, revision: session.revision, placements: session.placements }] });
  }

  return <>
    <section className="rehearsal-sort" aria-label={worked ? "Worked sort" : "Independent sort"}>
      <header className="rehearsal-card-bar">
        <h2>{worked ? "Worked example" : "Independent sort"}</h2>
        <OriginalSource revision={revision} citation={lesson.source} assist={() => {
          if (session.phase === "drill" && !session.assisted) change({ ...session, assisted: true });
        }} />
      </header>
      {worked ? <>
        <p>{lesson.prompt}</p>
        <WorkedSort lesson={lesson} variant={variant} choose={id => change({
          ...session, variant: id, exposed: Array.from(new Set([...session.exposed, id])),
        })} />
        <button className="rehearsal-primary" onClick={() => change({
          ...session, phase: "drill", assisted: false, placements: {},
        })}>{session.attempts.some(attempt => attempt.revision === revision.id) ? "Repeat the sort" : "Try an independent sort"}</button>
      </> : <>
        <p>{challenge.prompt}</p>
        {session.assisted && !checked && <p>Source opened · this check will be assisted.</p>}
        <CategorySort compact item={item} response={entries(session.placements)} locked={checked}
          onChange={response => change({ ...session, placements: Object.fromEntries(response.map(entry => entry.split("="))) })} />
        {checked ? <>
          <p role="status">{attempt?.result === "match" ? "All placements matched before help." :
            attempt?.result === "miss" ? "Some placements differed from the key." : "Checked with source help."} {challenge.reason}</p>
          <details>
            <summary>Answer key</summary>
            <ul>{challenge.tokens.map(token => <li key={token.id}>
              {token.label} → {lesson.categories.find(category => category.id === challenge.placements[token.id])?.label}
            </li>)}</ul>
          </details>
          <button onClick={() => change({ ...session, phase: "worked", placements: {}, assisted: false })}>Return to worked example</button>
        </> : <button className="rehearsal-primary" onClick={check} disabled={!complete}>Check placements</button>}
      </>}
    </section>
    <section className="rehearsal-progress" aria-label="Lesson progress">
      <span><b>{session.exposed.length} of {lesson.variants.length}</b> worked examples seen</span>
      {unaided.length > 0 && <span><b>{unaided.filter(attempt => attempt.result === "match").length} of {unaided.length}</b> unaided sorts matched</span>}
      {supported > 0 && <span><b>{supported}</b> assisted {supported === 1 ? "sort" : "sorts"}</span>}
    </section>
  </>;
}
