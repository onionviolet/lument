import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { NodeResizeControl, type Node, type NodeProps } from "@xyflow/react";
import { ArrowRight, Check, Copy, RotateCcw, ScanText, Square, Trash2, X } from "lucide-react";
import { MediaImage, Rich, RichInline } from "../ui";
import { gradeChoice } from "../assessment";
import { nameOfHelper, VERBS } from "./agents";
import { useActions, useLive, type Waiting } from "./context";
import { pageView, keepPageView } from "./device";
import { inText } from "./dom";
import { InkLayer } from "./Ink";
import { same, type Card } from "./model";
import { BLANK, standing, type Standing } from "./questions";

export type CardNode = Node<{ card: Card; ink?: Card[]; off?: { x: number; y: number } }, "card">;
export type WaitingNode = Node<{ waiting: Waiting }, "waiting">;
const isHan = (text: string) => { const n = text.match(/\p{Script=Han}/gu)?.length ?? 0; return n > 12 && n * 2 > text.replace(/\s/g, "").length * 0.7; };
const author = { you: "You", claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" };
const standingText: Record<Standing, string> = { new: "Not tried", missed: "Missed last time", due: "Time to try again", helped: "Right, just after help", right: "Right last time" };

/** Text that can be pointed at. Drawn once per text, so coloured marks and selections in it stay put. */
const PointText = memo(function PointText({ id, text }: { id: string; text: string }) {
  return <div className="bd-text nodrag" data-card-text={id} data-han={isHan(text) || undefined} onClick={inText}><Rich text={text} /></div>;
});

const Pages = lazy(() => import("./Pages"));
/** A reading as text, or as the printed pages it came from when its PDF is kept here. The text stays in the page either
 *  way: it is what notes, questions and helpers go by, and words picked on a page are looked up in it. */
function ReadingBody({ card }: { card: Card }) {
  const { w } = useLive(), [printed, setPrinted] = useState(() => pageView(card.id)), [why, setWhy] = useState("");
  const kept = card.source && w.sources.find((s) => s.id === card.source!.id)?.revisions.find((r) => r.id === card.source!.revision), original = kept?.extraction?.adapter === "pdfjs" ? kept.original : "";
  const pick = (page: boolean) => { setWhy(""); setPrinted(page); keepPageView(card.id, page); }, failed = useCallback((text: string) => { setWhy(text); setPrinted(false); }, []);
  const pages = printed && !!original;
  return <>
    {original && <div className="bd-views nodrag" role="group" aria-label="Show as"><button aria-pressed={pages} onClick={() => pick(true)}>Page</button><button aria-pressed={!pages} onClick={() => pick(false)}>Text</button></div>}
    {why && <p className="bd-quiet" role="status">{why}</p>}
    {pages && <Suspense fallback={<p className="bd-quiet bd-pulse">Opening the PDF</p>}><Pages id={card.id} original={original} failed={failed} /></Suspense>}
    <div className="bd-words" data-behind={pages || undefined} aria-hidden={pages || undefined}><PointText id={card.id} text={card.text ?? ""} /></div>
  </>;
}

/** A box that grows with its text and hands it in shortly after typing stops, when it is left, and when it goes away. */
function GrowingText({ value, save, placeholder, label, autoFocus, onDone, className }: { value: string; save: (text: string) => void; placeholder: string; label: string; autoFocus?: boolean; onDone?: (text: string) => void; className?: string }) {
  const [text, setText] = useState(value), box = useRef<HTMLTextAreaElement>(null), latest = useRef({ text, value, save });
  latest.current = { text, value, save };
  // Only what was typed here is handed in, so a text that came from another computer meanwhile isn't written over.
  const typed = useRef(false);
  const hand = () => { if (!typed.current) return; typed.current = false; if (latest.current.text !== latest.current.value) latest.current.save(latest.current.text); };
  useEffect(() => { if (document.activeElement !== box.current) setText(value); }, [value]);
  useEffect(() => { const t = setTimeout(hand, 500); return () => clearTimeout(t); }, [text]);
  useEffect(() => () => hand(), []);
  useLayoutEffect(() => { const el = box.current; if (el) { el.style.height = "0"; el.style.height = el.scrollHeight + "px"; } }, [text]);
  useEffect(() => { if (autoFocus) { box.current?.focus({ preventScroll: true }); box.current?.setSelectionRange(value.length, value.length); } }, []);
  return <textarea ref={box} className={"nodrag " + (className ?? "")} value={text} placeholder={placeholder} aria-label={label} rows={1}
    onChange={(e) => { typed.current = true; setText(e.target.value); }} onBlur={() => { if (typed.current) hand(); else setText(latest.current.value); if (document.activeElement !== box.current) onDone?.(latest.current.text); }}
    onKeyDown={(e) => { if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.stopPropagation(); e.currentTarget.blur(); } }} />;
}

function NoteBody({ card }: { card: Card }) {
  const { change, edit, leaveNote } = useActions(), { editing } = useLive(), open = editing === card.id;
  if (!open) return <div className="bd-note" onDoubleClick={() => edit(card.id)}>{card.text ? <Rich text={card.text} /> : <p className="bd-quiet">Double-click to write</p>}</div>;
  return <GrowingText className="bd-write" autoFocus value={card.text ?? ""} label="Note" placeholder="What do you think?" save={(text) => change("Write", [{ id: card.id, set: { text } }], "write:" + card.id)} onDone={(text) => leaveNote(card.id, text)} />;
}

/** The question with its blank as a box to type in, or its choices. */
function QuestionBody({ card }: { card: Card }) {
  const actions = useActions(), { w, round } = useLive(), { item, tried } = card.question!;
  const asked = round && round.cards[round.at] === card.id, choice = item.format === "single-choice";
  const [typed, setTyped] = useState(""), [result, setResult] = useState<{ right: boolean; response: string[] } | null>(null), [shown, setShown] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const start = () => { setTyped(""); setResult(null); setShown(false); };
  useEffect(() => { start(); if (asked) setTimeout(() => (box.current ?? document.querySelector<HTMLElement>(`[data-id="${card.id}"] .bd-choices button`))?.focus({ preventScroll: true }), 220); }, [asked, round?.id]);
  const done = card.proposed ? (tried ? { right: gradeChoice(item, tried), response: tried } : null) : result;
  const check = (response: string[]) => {
    if (!response[0]?.trim()) return;
    if (card.proposed) return actions.change("Try", [{ id: card.id, set: { question: { item, tried: response } } }]);
    setResult({ right: actions.answer(card, response), response });
  };
  const again = () => { start(); setTimeout(() => box.current?.focus({ preventScroll: true }), 0); };
  const key = item.options.filter((o) => item.key.includes(o.id)).map((o) => o.text).join(" or ");
  const open = !!done && (done.right || shown || !!card.proposed), stand = card.proposed ? undefined : standing(w, item);
  const [before, after] = item.prompt.includes(BLANK) ? item.prompt.split(BLANK) : [item.prompt, undefined];
  const input = <input ref={box} className="nodrag" aria-label="Your answer" value={done ? done.response[0] : typed} readOnly={!!done} data-right={done ? done.right : undefined}
    size={Math.max(3, Math.min(28, [...(done?.response[0] ?? typed)].length + 2))} onChange={(e) => setTyped(e.target.value)}
    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); if (!done) check([typed]); else if (asked) actions.next(); } }} />;
  return <div className="bd-question" data-asked={asked || undefined}>
    {after === undefined ? <div className="bd-prompt"><RichInline text={item.prompt} /></div> : <p className="bd-prompt">{before}{input}{after}</p>}
    {choice ? <div className="bd-choices" role="group" aria-label="Choices">{item.options.map((o) => {
      const mine = done?.response.includes(o.id), good = open && item.key.includes(o.id);
      return <button key={o.id} className="nodrag" aria-pressed={!!mine} disabled={!!done} data-right={good ? true : mine ? done!.right : undefined} onClick={() => check([o.id])}><RichInline text={o.text} />{good && <Check size={14} aria-hidden />}</button>;
    })}</div> : after === undefined && input}
    {!done && !choice && <button className="bd-small nodrag" onClick={() => check([typed])} disabled={!typed.trim()}>Check</button>}
    <div role="status">
      {done && <p className={"bd-verdict " + (done.right ? "good" : "bad")}>{done.right ? "Right" : card.proposed || shown ? `Not this one. It says: ${key}` : "Not yet"}</p>}
      {open && item.explanation && <p className="bd-why">{item.explanation}</p>}
    </div>
    {done && !card.proposed && <div className="bd-row">
      {!open && <button className="bd-small nodrag" onClick={() => { actions.reveal(card); setShown(true); }}>Show the answer</button>}
      {!asked && <button className="bd-small nodrag" onClick={again}><RotateCcw size={13} aria-hidden /> Try again</button>}
      {asked && <button className="bd-small bd-go nodrag" onClick={actions.next}>Next <ArrowRight size={13} aria-hidden /></button>}
    </div>}
    {card.proposed && done && <p className="bd-quiet">Is that key right? Check it against the marked sentence, then keep or throw it away.</p>}
    {stand && !asked && !done && <p className="bd-standing" data-standing={stand}>{standingText[stand]}</p>}
  </div>;
}

function WordBody({ card }: { card: Card }) {
  const [open, setOpen] = useState(false), word = card.word!;
  return <button className="bd-word" aria-expanded={open} onClick={() => setOpen(!open)} aria-label={open ? `${word.text}, ${word.reading}, ${word.meaning}. Hide` : `${word.text}. Show reading and meaning`}>
    <b lang="zh">{word.text}</b>
    {open ? <><span>{word.reading}</span><span>{word.meaning || "No meaning found"}</span>{word.sentence && <small lang="zh">{word.sentence}</small>}</> : <span className="bd-quiet">What does it mean?</span>}
  </button>;
}

function PictureBody({ card }: { card: Card }) {
  const actions = useActions(), { reading, canReadPictures } = useLive(), p = card.picture!, words = p.lines?.map((l) => l.text).join("\n") ?? "";
  return <div className="bd-picture">
    <div className="bd-picture-frame" data-card-picture={card.id} style={{ aspectRatio: `${p.width} / ${p.height}` }}><MediaImage value={p.src} className="bd-image" alt={p.alt} /></div>
    <div className="bd-row">
      {!p.lines && canReadPictures && <button className="bd-small nodrag" disabled={reading.has(card.id)} onClick={() => actions.readPicture(card)}><ScanText size={14} aria-hidden /> {reading.has(card.id) ? "Reading it. The first time can take a minute." : "Read the words in it"}</button>}
      {p.lines && (words ? <button className="bd-small nodrag" onClick={() => actions.addReading(words, card.title || "From a picture", card)}><Copy size={13} aria-hidden /> Make it a reading</button> : <span className="bd-quiet">No words found in this picture</span>)}
    </div>
  </div>;
}

const segments = new Intl.Segmenter("en", { granularity: "word" });
export const countOf = (text: string, unit: "words" | "characters") => unit === "characters" ? [...text.trim()].length : Array.from(segments.segment(text)).filter((s) => s.isWordLike).length;
/** The draft itself stays plain text in the page, so any words in it can be pointed at and marked like a reading's. */
function DraftText({ card }: { card: Card }) {
  const { change } = useActions(), el = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), latest = useRef(card);
  latest.current = card;
  // Only what was typed here is saved. A version that came from another computer meanwhile is shown, not written over.
  const typed = useRef(false), shown = () => el.current?.innerText.replace(/\n$/, "") ?? "";
  const show = () => { if (el.current && !typed.current && shown() !== (latest.current.text ?? "")) el.current.textContent = latest.current.text ?? ""; };
  const hand = () => { clearTimeout(timer.current); if (!el.current || !typed.current) return; typed.current = false; const text = shown(); if (text !== (latest.current.text ?? "")) change("Write", [{ id: card.id, set: { text } }], "write:" + card.id); };
  useLayoutEffect(() => { if (document.activeElement !== el.current) show(); }, [card.text]);
  useEffect(() => () => hand(), []);
  return <div ref={el} className="bd-draft-text bd-text nodrag" data-card-text={card.id} data-empty={!card.text || undefined} contentEditable="plaintext-only" suppressContentEditableWarning onClick={inText} role="textbox" aria-multiline aria-label="Your draft" spellCheck
    data-placeholder="Write here" onInput={() => { typed.current = true; el.current!.toggleAttribute("data-empty", !el.current!.innerText.trim()); clearTimeout(timer.current); timer.current = setTimeout(hand, 500); }} onBlur={() => { hand(); show(); }}
    onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); e.currentTarget.blur(); } }} />;
}
function DraftBody({ card }: { card: Card }) {
  const actions = useActions(), { canAsk } = useLive(), d = card.draft!, unit = d.unit ?? "words", count = countOf(card.text ?? "", unit);
  return <div className="bd-draft">
    <GrowingText className="bd-draft-ask" value={d.ask} label="The question this answers" placeholder="Paste the question this answers" save={(ask) => actions.change("Edit the question", [{ id: card.id, set: { draft: { ...d, ask } } }], "ask:" + card.id)} />
    <DraftText card={card} />
    <div className="bd-row bd-draft-foot">
      <label className="bd-count" data-over={d.limit && count > d.limit ? true : undefined}><span>{count} of</span><input className="nodrag" type="number" min={1} max={100000} value={d.limit ?? ""} placeholder="any" aria-label={`Most ${unit}`}
        onChange={(e) => { const limit = Math.floor(Number(e.target.value)); actions.change("Change the limit", [{ id: card.id, set: { draft: { ...d, limit: limit > 0 ? Math.min(limit, 100000) : undefined } } }], "limit:" + card.id); }} /></label>
      <button className="bd-small nodrag" onClick={() => actions.change("Count " + (unit === "words" ? "characters" : "words"), [{ id: card.id, set: { draft: { ...d, unit: unit === "words" ? "characters" : "words" } } }])}>{unit}</button>
      <span className="bd-push" />
      {canAsk && <button className="bd-small nodrag" disabled={!card.text?.trim()} onClick={() => actions.send("comment", "", [{ card: card.id }])}>Comment on it</button>}
      <button className="bd-small nodrag" onClick={() => actions.newVersion(card)}>New version</button>
    </div>
  </div>;
}

function AnswerBody({ card }: { card: Card }) {
  const { send } = useActions(), { canAsk } = useLive();
  return <div className="bd-answer">
    {card.ask?.words && <p className="bd-asked">You: {card.ask.words}</p>}
    <PointText id={card.id} text={card.text ?? ""} />
    {canAsk && (card.ask?.kind === "explain" || card.ask?.kind === "ask") && !card.proposed && <button className="bd-small nodrag" onClick={() => send("test", "", [{ card: card.id }])}>Test me on this</button>}
  </div>;
}

const titled = new Set(["reading", "picture", "draft"]);
const heading = (card: Card) => card.kind === "draft" ? `${card.title || "Draft"}${card.draft!.version > 1 ? ` · version ${card.draft!.version}` : ""}` : card.title || (card.kind === "picture" ? "Picture" : "Untitled");
function Title({ card }: { card: Card }) {
  const { change } = useActions(), [open, setOpen] = useState(false);
  // A reading that starts with its own name shows it once, until you zoom out.
  const twice = card.kind === "reading" && new RegExp("^#+ ").test(card.text ?? "") && card.text!.split("\n")[0].replace(/^#+ /, "").trim() === card.title;
  return <div className="bd-title" data-twice={twice || undefined}>{open
    ? <input className="nodrag" autoFocus defaultValue={card.title ?? ""} aria-label="Name" onBlur={(e) => { setOpen(false); change("Rename", [{ id: card.id, set: { title: e.target.value.trim() || undefined } }]); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.stopPropagation(); e.currentTarget.blur(); } }} />
    : <span onDoubleClick={() => setOpen(true)} data-tip="Drag to move. Double-click to rename.">{heading(card)}</span>}</div>;
}

export const CardView = memo(function CardView({ data: { card, ink, off }, selected, dragging }: NodeProps<CardNode>) {
  const actions = useActions(), by = card.by ?? "you", kind = card.kind;
  const canKeep = kind !== "question" || !!card.question?.tried;
  return <><div className="bd-card" data-kind={kind} data-by={by} data-proposed={card.proposed || undefined} data-picked={selected || undefined} data-dragging={dragging || undefined}>
    {titled.has(kind) && <Title card={card} />}
    {by !== "you" && <p className="bd-by">{author[by]}{card.ask && kind === "answer" ? ` · ${(VERBS as Record<string, { label: string }>)[card.ask.kind]?.label ?? ""}` : kind === "question" ? " · question" : ""}</p>}
    {kind === "reading" && <ReadingBody card={card} />}
    {kind === "note" && <NoteBody card={card} />}
    {kind === "question" && card.question && <QuestionBody card={card} />}
    {kind === "word" && card.word && <WordBody card={card} />}
    {kind === "picture" && card.picture && <PictureBody card={card} />}
    {kind === "draft" && card.draft && <DraftBody card={card} />}
    {kind === "answer" && <AnswerBody card={card} />}
    {kind === "label" && <NoteBody card={card} />}
    {card.proposed && <div className="bd-row bd-decide">
      {canKeep ? <button className="bd-small bd-go nodrag" onClick={() => actions.keep(card)}><Check size={14} aria-hidden /> Keep</button> : <span className="bd-quiet">Try it before you keep it</span>}
      <button className="bd-small nodrag" onClick={() => actions.remove([card.id])}><X size={14} aria-hidden /> Throw away</button>
    </div>}
    {selected && kind !== "sketch" && <NodeResizeControl position="right" className="bd-resize" minWidth={160} maxWidth={1200} resizeDirection="horizontal" />}
    {selected && !card.proposed && <button className="bd-remove nodrag" aria-label="Remove from the board" data-keys="⌫" onClick={() => actions.remove([card.id])}><Trash2 size={14} aria-hidden /></button>}
  </div>{ink && <InkLayer card={card} strokes={ink} off={off} />}</>;
}, (a, b) => a.selected === b.selected && a.dragging === b.dragging && a.data.ink === b.data.ink && (a.data.card === b.data.card || same(a.data.card, b.data.card)));

export const WaitingView = memo(function WaitingView({ data: { waiting } }: NodeProps<WaitingNode>) {
  const actions = useActions(), { helper, verb, soFar, error } = waiting;
  return <div className="bd-card" data-kind="answer" data-by={helper} data-proposed data-waiting={!error || undefined}>
    <p className="bd-by">{nameOfHelper[helper]} · {VERBS[verb].label}</p>
    <div role="status">{error ? <p className="bd-verdict bad">{error}</p> : soFar && verb !== "test" && verb !== "comment" ? <div className="bd-text"><Rich text={soFar} /></div> : <p className="bd-quiet bd-pulse">Working on it</p>}</div>
    <div className="bd-row">{error && <button className="bd-small nodrag" onClick={() => actions.retry(waiting.id)}><RotateCcw size={13} aria-hidden /> Ask again</button>}
      <button className="bd-small nodrag" onClick={() => actions.dismiss(waiting.id)}>{error ? <><X size={13} aria-hidden /> Close</> : <><Square size={11} aria-hidden /> Stop</>}</button></div>
  </div>;
});
export const nodeTypes = { card: CardView, waiting: WaitingView };
