import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { applyNodeChanges, Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, type Node, type NodeChange } from "@xyflow/react";
import { BookOpenText, Ellipsis, FileImage, Maximize, Minus, Pencil, PenLine, Play, Plus, Redo2, StickyNote, Undo2, X } from "lucide-react";
import { disclose, startRun } from "../assessment";
import { useChineseDictionary } from "../chinese-dictionary";
import { getBlob, storeMedia } from "../db";
import { isRef, refHash } from "../media";
import type { Workspace } from "../model";
import { holdsQuit } from "../slow-jobs";
import { helperBridge, HELPERS, nameOfHelper, readComments, readQuestions, request, VERBS, type Helper, type HelperBridge, type Pointed, type Verb } from "./agents";
import { quoteAt, sentenceAt, findQuote } from "./anchor";
import { addSource, sourceFrom } from "../library-actions";
import { SCAN } from "../document-contract";
import { readingOf } from "../pdf-text";
import { nodeTypes } from "./Cards";
import { Composer } from "./Composer";
import { ActionsContext, LiveContext, type Actions, type Live, type Point, type Round, type Waiting } from "./context";
import { deviceId, keepLastBoard, keepLookedUp, keepPageView, keepPicked, keepView, lastView, lookedUp, pickedHelpers } from "./device";
import { drawn } from "./dom";
import { BoardTiles } from "./Tiles";
import { apart, boxOf, packed, touches } from "./strokes";
import { PenBar, PENS, PenSheet, roomOf, tie, type Pen, type Sheet } from "./Ink";
import { changeBoard, changeCards, newBoard, takeBackStep, withInk, type Board as BoardData, type Card, type CardChange, type CardKind, type From, type Place, type Step, type WordData } from "./model";
import { AIPanel, BoardsPanel, ReadingPanel, WordsPanel } from "./Panels";
import { around, beside, freePlace, pushDown, SIZE, type Side } from "./place";
import { answer, askedItem, checkedByLearner, collectionOf, hideWords, rawExcerpt, round as dueCards, sourceFor, withQuestions } from "./questions";
import { sampleBoards } from "./samples";
import { SharedPart, useShared, type SharedState } from "./Shared";
import { rangeOf, textOnScreen, Threads, wordsPicked, type Thread } from "./Threads";
import { WordHover } from "./WordHover";
import { asWord, withWords, wordAt } from "./words";
import "@xyflow/react/dist/base.css";
import "./board.css";

const put = (w: Workspace, board: BoardData): Workspace =>
  withWords(withQuestions({ ...w, boards: w.boards?.some((b) => b.id === board.id) ? w.boards.map((b) => (b.id === board.id ? board : b)) : [...(w.boards ?? []), board] }, board), board);
/** Adds the samples that aren't there and brings back the ones that were removed. */
const withSamples = (w: Workspace) => sampleBoards().reduce((next, b) => { const mine = next.boards?.find((x) => x.id === b.id); return !mine ? put(next, b) : mine.gone ? put(next, changeBoard(mine, { gone: undefined }, deviceId())) : next; }, w);

/** The page for boards: one of them, or all of them when none is named. Lumen's one library does the saving. */
export default function BoardPage({ w, boardId, naming, update, readOnly, saveState, open }: { w: Workspace; boardId?: string; /** Came here to start one, so the name is asked for first. */ naming?: boolean; update: CanvasProps["update"]; readOnly: boolean; saveState: string; open: (id?: string) => void }) {
  const [said, setSaid] = useState(""), shared = useShared(w, update, put, readOnly);
  const board = w.boards?.find((b) => b.id === boardId && !b.gone), removed = (w.boards ?? []).filter((b) => b.gone);
  const add = (title: string) => { const b = newBoard(title, deviceId()); update((now) => put(now, b)); open(b.id); };
  if (board) return <ReactFlowProvider key={board.id}><Canvas w={w} board={board} update={update} open={open} add={add} said={said} say={setSaid} saveState={saveState} readOnly={readOnly} shared={shared} /></ReactFlowProvider>;
  return <div className="bd-all">
    <h1>Boards</h1>
    <p>A board holds what you read, and everything you think about it, in one place.</p>
    <form className="bd-row" onSubmit={(e) => { e.preventDefault(); const t = new FormData(e.currentTarget).get("title")?.toString().trim(); if (t) add(t); }}><input name="title" aria-label="Name" placeholder="What are you studying?" autoFocus={naming || !w.boards?.some((b) => !b.gone)} maxLength={200} disabled={readOnly} /><button className="primary" disabled={readOnly}>Start a board</button></form>
    <BoardTiles w={w} enabled open={open} whole />
    {!readOnly && !sampleBoards().every((s) => w.boards?.some((b) => b.id === s.id && !b.gone)) && <button className="bd-link" onClick={() => { update(withSamples); open(sampleBoards()[0].id); }}>Look at the sample boards</button>}
    {removed.length > 0 && <details><summary>Removed ({removed.length})</summary><ul className="bd-list">{removed.map((b) => <li key={b.id}><button disabled={readOnly} onClick={() => { update((now) => put(now, changeBoard(now.boards!.find((x) => x.id === b.id)!, { gone: undefined }, deviceId()))); open(b.id); }}><span>{b.title}</span><small>Bring back</small></button></li>)}</ul></details>}
  </div>;
}
/** Puts the board's own controls in the bar at the top, beside its name. */
function InBar({ children }: { children: ReactNode }) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setBar(document.getElementById("bar-end")), []);
  return bar && createPortal(children, bar);
}

const typingNow = () => !!(document.activeElement as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]");
type PanelName = "boards" | "reading" | "words" | "ai" | null;
interface CanvasProps { w: Workspace; board: BoardData; update: (fn: (w: Workspace) => Workspace) => void; open: (id?: string) => void; add: (title: string) => void; said: string; say: (text: string) => void; saveState: string; readOnly: boolean; shared?: SharedState }

function Canvas({ w, board, update, open, add, said, say, saveState, readOnly, shared }: CanvasProps) {
  const flow = useReactFlow(), area = useRef<HTMLDivElement>(null), device = deviceId();
  const [points, setPoints] = useState<Point[]>([]), [waiting, setWaiting] = useState<Waiting[]>([]), [editing, setEditing] = useState<string | null>(null);
  const [round, setRound] = useState<Round | null>(null), [panel, setPanel] = useState<PanelName>(null), [hovered, setHovered] = useState<string | null>(null);
  const [nodes, setNodes] = useState<Node[]>([]), [zoom, setZoom] = useState(1), [reading, setReading] = useState<ReadonlySet<string>>(new Set());
  const [bridge, setBridge] = useState<HelperBridge>(), [found, setFound] = useState<Helper[]>([]), [looking, setLooking] = useState(true), [picked, setPicked] = useState<Helper[]>(pickedHelpers);
  const [looked, setLooked] = useState<WordData[]>(() => lookedUp(board.id)), [history, setHistory] = useState<{ undo: Step[]; redo: Step[] }>({ undo: [], redo: [] });
  const [pagesDrawn, setDrew] = useState(0);
  const inkWas = useRef<Map<string, Card[]>>(undefined), { cards, ink } = useMemo(() => withInk(board, inkWas.current), [board]), texts = useMemo(() => cards.map((c) => c.text ?? "").join("\u0000"), [cards]);
  const dictionary = useChineseDictionary(/\p{Script=Han}/u.test(texts) || cards.some((c) => c.picture?.lines?.length));
  const taken = useMemo(() => new Set(cards.flatMap((c) => (c.word ? [c.word.text] : []))), [cards]);
  const canReadPictures = !!window.lumenDesktop?.board?.readPicture;
  const helpers = useMemo(() => HELPERS.filter((h) => found.includes(h)), [found]);
  const chosen = useMemo(() => { const p = picked.filter((h) => helpers.includes(h)); return p.length ? p : helpers.slice(0, 1); }, [picked, helpers]);
  const aiOff = !w.preferences.aiEnabled ? "app" as const : board.ai === "off" ? "board" as const : !helpers.length ? "none" as const : undefined;
  const [pen, setPen] = useState<Pen | null>(null);
  inkWas.current = ink;
  const joined = useRef({ key: "", at: 0 }), heights = useRef(new Map<string, number>()), typed = useRef(false);
  const now = useRef({ w, board, cards, waiting, points, history, round, chosen, bridge, nodes, dictionary, taken });
  now.current = { w, board, cards, waiting, points, history, round, chosen, bridge, nodes, dictionary, taken };

  // ---- Changing the board. Every change is one step back; quick changes to the same thing join. ----
  const commit = useCallback((make: (b: BoardData) => BoardData): { before: BoardData; after: BoardData } | undefined => {
    let done: { before: BoardData; after: BoardData } | undefined;
    try {
      update((lib) => {
        const before = lib.boards?.find((b) => b.id === now.current.board.id);
        if (!before) return lib;
        const after = make(before);
        if (after === before) return lib;
        const next = put(lib, after);
        done = { before, after };
        return next;
      });
    } catch (e) { say((e as Error).message); done = undefined; }
    // Two answers can land before the next drawing. The second must see the cards of the first.
    if (done) now.current.board = done.after;
    return done;
  }, [update]);
  const change = useCallback((says: string, make: CardChange[] | ((b: BoardData) => BoardData), join = "") => {
    const done = commit(typeof make === "function" ? make : (b) => changeCards(b, make, device));
    if (!done) return;
    const time = Date.now(), again = !!join && joined.current.key === join && time - joined.current.at < 2500;
    joined.current = { key: join, at: time };
    setHistory(({ undo }) => ({ redo: [], undo: again && undo.length ? [...undo.slice(0, -1), { ...undo[undo.length - 1], after: done.after }] : [...undo, { board: board.id, ...done, says }].slice(-200) }));
  }, [commit]);
  const step = (way: "undo" | "redo") => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const list = now.current.history[way], last = list[list.length - 1];
    if (!last) return;
    joined.current.key = "";
    const done = commit((b) => takeBackStep(b, last, device)), back = done && { board: board.id, ...done, says: last.says };
    setHistory((h) => way === "undo" ? { undo: h.undo.slice(0, -1), redo: back ? [...h.redo, back] : h.redo } : { redo: h.redo.slice(0, -1), undo: back ? [...h.undo, back] : h.undo });
    say(`${way === "undo" ? "Took back" : "Did again"}: ${last.says.toLowerCase()}`);
  };

  // ---- Where things are ----
  const places = () => {
    const map = new Map<string, Place>();
    for (const n of now.current.nodes) map.set(n.id, { x: n.position.x, y: n.position.y, w: n.measured?.width ?? (n.width as number) ?? 200, h: n.measured?.height ?? heights.current.get(n.id) ?? 120 });
    // Cards made a moment ago that aren't drawn yet.
    for (const c of now.current.board.cards) if (!c.gone && c.kind !== "ink" && c.kind !== "sketch" && !map.has(c.id)) map.set(c.id, { ...c.place, h: c.place.h || SIZE[c.kind].h });
    return map;
  };
  const spot = (from: Point | From | undefined, kind: CardKind, also: Place[] = [], side: Side = "right"): Place => {
    const all = places(), size = SIZE[kind], taken = [...all.values(), ...also], home = from && all.get(from.card);
    if (!home) { const r = area.current!.getBoundingClientRect(), c = flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 3 }); return { ...freePlace(taken, { x: c.x - size.w / 2, y: c.y, ...size }), h: 0 }; }
    const range = rangeOf(from), box = range?.getClientRects()[0], el = range && textOnScreen(from.card)?.closest(".react-flow__node")?.getBoundingClientRect();
    return { ...beside(home, box && el ? (box.top - el.top) / flow.getZoom() - 10 : 0, size, taken, side), h: 0 };
  };
  /** Where a card is after it was dragged. A sketch is drawn around its lines, which may start before its place. */
  const placeOf = (n: Node): Place => { const off = n.data.off as { x: number; y: number } | undefined; return rounded({ x: n.position.x - (off?.x ?? 0), y: n.position.y - (off?.y ?? 0), w: (n.width as number) ?? n.measured?.width ?? 200, h: 0 }); };
  const rounded = (p: Place): Place => ({ x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w), h: 0 });
  const show = (ids: string[], duration = 200) => {
    const all = places(), area_ = around(ids.flatMap((id) => all.get(id) ?? []));
    if (!area_) return;
    // The bars at the top and bottom stay clear of the cards.
    const r = area.current!.getBoundingClientRect(), wide = r.width - 80, high = r.height - 140, z = Math.min(1.1, Math.max(0.08, Math.min(wide / area_.w, high / area_.h)));
    void flow.setViewport({ x: (r.width - area_.w * z) / 2 - area_.x * z, y: 52 + (high - area_.h * z) / 2 - area_.y * z, zoom: z }, { duration });
  };
  // While the board glides, the next move starts from where it is going, so two quick moves add up.
  const aim = useRef({ v: { x: 0, y: 0, zoom: 1 }, until: 0 });
  /** Moves the board only when the new card would be out of sight, or under the bar and the message above it. */
  const reachInto = (p: Place, h = 160) => {
    const r = area.current!.getBoundingClientRect(), v = Date.now() < aim.current.until ? aim.current.v : flow.getViewport(), z = v.zoom, a = { x: r.left + v.x + p.x * z, y: r.top + v.y + p.y * z }, right = a.x + p.w * z, low = a.y + h * z;
    const dx = right > r.right - 24 ? r.right - 24 - right : a.x < r.left + 24 ? r.left + 24 - a.x : 0, dy = low > r.bottom - 116 ? r.bottom - 116 - low : a.y < r.top + 70 ? r.top + 70 - a.y : 0;
    if (!dx && !dy) return;
    aim.current = { v: { x: v.x + dx, y: v.y + dy, zoom: z }, until: Date.now() + 200 };
    void flow.setViewport(aim.current.v, { duration: 200, interpolate: "linear" });
  };
  const drawnText = (id: string) => { const el = textOnScreen(id); return el ? drawn(el).text : cards.find((c) => c.id === id)?.text ?? ""; };
  const nameOfCard = (c: Card) => c.title || (c.kind === "sketch" ? "Sketch" : "") || (c.kind === "draft" ? c.draft!.ask.slice(0, 200) || "Draft" : c.kind === "word" ? c.word!.text : c.kind === "note" ? "Note" : c.kind === "answer" ? `Answer from ${nameOfHelper[c.by as Helper] ?? "a helper"}` : "Reading");
  const pointed = (list: Point[]): Pointed[] => list.flatMap((p): Pointed[] => {
    const c = now.current.cards.find((x) => x.id === p.card);
    if (!c) return [];
    const text = c.kind === "word" ? [c.word!.text, c.word!.reading, c.word!.meaning, c.word!.sentence].filter(Boolean).join("\n") : c.kind === "question" ? c.question!.item.prompt : c.kind === "picture" ? (c.picture!.lines?.map((l) => l.text).join("\n") || c.picture!.alt) : textOnScreen(c.id) ? drawnText(c.id) : c.text ?? "";
    // A note goes along with the words it is about.
    const about = c.kind === "note" ? pointed((c.from ?? []).filter((f) => now.current.cards.find((x) => x.id === f.card)?.kind === "reading")) : [];
    return [...about, { title: nameOfCard(c), text: c.kind === "draft" && c.draft!.ask ? `The question: ${c.draft!.ask}\n\nThe draft:\n${text}` : text, ...(p.quote ? { quote: p.quote } : {}), ...(c.kind === "draft" || c.kind === "note" ? { mine: true } : {}) }];
  });

  // ---- Making cards ----
  const make = (says: string, kind: CardKind, set: Partial<Card>, from: Point[] = [], side?: Side) => {
    const id = crypto.randomUUID(), place = rounded(spot(from[0], kind, [], side));
    heights.current.set(id, SIZE[kind].h);
    change(says, [{ id, kind, set: { by: "you", ...set, place, ...(from.length ? { from } : {}) } }]);
    reachInto(place);
    return id;
  };
  const addReading = (text: string, title: string, near?: Card, source?: { id: string; revision: string }, printed = false) => {
    // A printed page needs more room than its text. On a phone it would be too small to read, so there the text comes first.
    const id = crypto.randomUUID(), all = [...places().values()], area_ = around(all), size = printed ? { ...SIZE.reading, w: 820 } : SIZE.reading;
    if (printed && area.current!.clientWidth >= 720) keepPageView(id, true);
    const place = rounded(near ? beside(places().get(near.id)!, 0, size, all) : freePlace(all, area_ ? { x: area_.x + area_.w + 90, y: area_.y, ...size } : { x: 0, y: 0, ...size }));
    change("Add a reading", [{ id, kind: "reading", set: { place, text, by: "you", ...(title ? { title } : {}), ...(source ? { source } : {}), ...(near ? { from: [{ card: near.id }] } : {}) } }]);
    setTimeout(() => void (area.current && flow.setCenter(place.x + place.w / 2, place.y + (area.current.clientHeight / 2 - 48), { zoom: 1, duration: 200 })), 60);
  };
  // A new card has no earlier picture to race with, but Lumen must not close before the picture is on the board.
  const addPicture = (file: Blob, name = "") => holdsQuit((async () => {
    try {
      const size = await createImageBitmap(file), src = await storeMedia(file), id = crypto.randomUUID(), place = rounded(spot(undefined, "picture"));
      change("Add a picture", [{ id, kind: "picture", set: { place: { ...place, w: Math.min(560, Math.max(220, Math.round(size.width / 2))) }, by: "you", ...(name ? { title: name } : {}), picture: { src, width: size.width, height: size.height, alt: name || "Picture" } } }]);
      reachInto(place, 300);
    } catch (e) { say(`That picture could not be added. ${(e as Error).message}`); }
  })());
  /** A scan has no text to read in, so its pages come as pictures, one under the other. */
  const addScan = async (file: File) => {
    const { pdfPictures, MOST_PAGES } = await import("../pdf-pictures"), name = file.name.replace(/\.[^.]+$/, ""), made = await pdfPictures(await file.arrayBuffer(), say), home = rounded(spot(undefined, "picture")), w = 640;
    let y = home.y;
    const changes: CardChange[] = [];
    for (const { blob, number, width, height } of made.pictures) {
      const src = await storeMedia(blob), title = `${name}, page ${number}`;
      changes.push({ id: crypto.randomUUID(), kind: "picture", set: { place: { x: home.x, y, w, h: 0 }, by: "you", title, picture: { src, width, height, alt: title } } });
      y += Math.round((w * height) / width) + 90;
    }
    change("Add a scan", changes);
    reachInto(home, 300);
    say(`This PDF is a scan, so its pages are here as pictures.${made.of > MOST_PAGES ? ` Only the first ${MOST_PAGES} of ${made.of} fit.` : ""}`);
  };
  const addFile = (file: File) => file.type.startsWith("image/") ? addPicture(file, file.name.replace(/\.[^.]+$/, "")) : holdsQuit((async () => {
    try {
      const { readSourceFile } = await import("../documents"), doc = await readSourceFile(file, new AbortController().signal, say), original = await storeMedia(doc.original);
      // The file itself is kept in the library. One that is there already isn't added twice.
      const old = now.current.w.sources.flatMap((s) => s.revisions.map((r) => ({ s, r }))).find(({ r }) => r.original === original && r.text === doc.text), made = old ? undefined : sourceFrom(doc, original);
      if (made) update(addSource(made));
      const source = old?.s ?? made!, revision = old?.r ?? made!.revisions[0];
      addReading(readingOf(revision), source.title, undefined, { id: source.id, revision: revision.id }, doc.extraction?.adapter === "pdfjs");
      say("");
    } catch (e) { const why = (e as Error).message; if (why === SCAN) await addScan(file); else say(why); }
  })());
  const chooseFile = () => { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*,.pdf,.docx,.md,.markdown,.txt,.csv,.tsv"; i.onchange = () => { if (i.files?.[0]) void addFile(i.files[0]); }; i.click(); };

  // ---- Asking ----
  const settle = (id: string, set: Partial<Waiting> | null) => setWaiting((all) => (set ? all.map((x) => (x.id === id ? { ...x, ...set } : x)) : all.filter((x) => x.id !== id)));
  const run = async (job: Waiting, asked: { rules: string; words: string }) => {
    const bridge = now.current.bridge;
    if (!bridge) return settle(job.id, { error: "No AI app was found on this computer." });
    try {
      const text = await bridge.ask({ id: job.id, helper: job.helper, ...asked }, (soFar) => settle(job.id, { soFar }));
      if (!now.current.waiting.some((x) => x.id === job.id)) return;
      land(job, text.trim());
    } catch (e) { settle(job.id, { error: String((e as Error)?.message ?? e) }); }
  };
  const land = (job: Waiting, text: string) => {
    const by = job.helper, from = job.points, first = from[0], here = nodes_().get(job.id) ?? job.place, b = now.current.board;
    if (!text) throw new Error("Nothing came back.");
    const changes: CardChange[] = [], also: Place[] = [];
    if (job.verb === "test") {
      const card = b.cards.find((c) => c.id === first.card && !c.gone);
      if (!card) throw new Error("The card you pointed at is gone.");
      const material = drawnText(card.id), { questions, left } = readQuestions(text, material);
      for (const q of questions) {
        const at = findQuote(material, { quote: q.quote })!, anchor: From = { card: card.id, ...quoteAt(material, at.start, at.end) }, excerpt = rawExcerpt(card.text ?? "", q.quote);
        if (!excerpt) continue;
        const place = rounded(spot(anchor, "question", also));
        also.push({ ...place, h: SIZE.question.h });
        changes.push({ id: crypto.randomUUID(), kind: "question", set: { place, by, proposed: true, from: [anchor], question: { item: askedItem(sourceFor(now.current.w, b, card, excerpt), q) } } });
      }
      if (!changes.length) throw new Error("None of its questions could be matched to a sentence here, so they were left out.");
      if (left) say(`${left === 1 ? "1 question" : left + " questions"} left out, because the sentence it named isn't in this text.`);
    } else if (job.verb === "comment") {
      const material = drawnText(first.card), comments = readComments(text, material);
      if (!comments.length) throw new Error("None of its comments could be matched to your words, so they were left out.");
      for (const c of comments) {
        const at = findQuote(material, { quote: c.quote })!, anchor: From = { card: first.card, ...quoteAt(material, at.start, at.end) }, place = rounded(spot(anchor, "answer", also));
        also.push({ ...place, h: 130 });
        changes.push({ id: crypto.randomUUID(), kind: "answer", set: { place, by, proposed: true, text: c.comment, from: [anchor], ask: { kind: "comment", words: "" } } });
      }
    } else changes.push({ id: crypto.randomUUID(), kind: "answer", set: { place: rounded(here), by, proposed: true, text, from, ask: { kind: job.verb, words: job.said } } });
    for (const c of changes) heights.current.set(c.id, SIZE[c.kind!].h);
    settle(job.id, null);
    change(`${VERBS[job.verb].label}: ${nameOfHelper[by]}`, changes);
    // Once its real height is known, a card that landed half under the bar is brought up. If you are writing or looked away, the board stays put.
    setTimeout(() => {
      const p = places().get(changes[0].id), r = area.current?.getBoundingClientRect();
      if (!p || !r || typingNow()) return;
      const a = flow.flowToScreenPosition({ x: p.x, y: p.y });
      if (a.x < r.right && a.x + p.w * flow.getZoom() > r.left && a.y > r.top && a.y < r.bottom) reachInto(p, Math.min(p.h, (r.height - 180) / flow.getZoom()));
    }, 260);
  };
  const nodes_ = places;
  const send = (verb: Verb, said: string, points: Point[], to: Helper[] = now.current.chosen) => {
    const { w, board, bridge } = now.current;
    if (!w.preferences.aiEnabled || board.ai === "off" || !bridge || !to.length) return setPanel("ai");
    const material = pointed(points), asked = request(verb, material, said, board.ai), also: Place[] = [];
    if (!material.length) return;
    const jobs = to.map((helper): Waiting => { const place = rounded(spot(points[0], "answer", also)); also.push({ ...place, h: SIZE.answer.h }); return { id: crypto.randomUUID(), place, from: points, helper, verb, said, soFar: "", points }; });
    now.current.waiting = [...now.current.waiting, ...jobs];
    setWaiting((all) => [...all, ...jobs]); setPoints([]); getSelection()?.removeAllRanges();
    reachInto(jobs[0].place);
    for (const job of jobs) void run(job, asked);
  };

  const actions = useRef<Actions>(null!);
  actions.current = {
    change, send, point: setPoints, edit: setEditing,
    leaveNote: (id, text) => {
      setEditing(null);
      if (text.trim()) return;
      // A note left empty goes away. One that was only just added leaves no step to undo either.
      const last = now.current.history.undo.at(-1), fresh = !!last && !last.before.cards.some((c) => c.id === id) && last.after.cards.some((c) => c.id === id);
      if (!fresh) return change("Remove an empty note", [{ id, set: { gone: true } }]);
      if (commit((b) => changeCards(b, [{ id, set: { gone: true } }], device))) setHistory((h) => ({ ...h, undo: h.undo.slice(0, -1) }));
    },
    answer: (card, response) => {
      let right = false, runId = round?.runId;
      try { update((lib) => { const b = lib.boards!.find((x) => x.id === board.id)!, r = answer(lib, b, card.question!.item, response, round?.cards.includes(card.id) ? runId : undefined); right = r.correct; return r.w; }); } catch (e) { say((e as Error).message); }
      setRound((r) => r && r.cards[r.at] === card.id && !r.answered ? { ...r, answered: true, right: r.right + (right ? 1 : 0), missed: r.missed + (right ? 0 : 1) } : r);
      return right;
    },
    reveal: (card) => { try { update((lib) => { const last = (lib.questionAttempts ?? []).filter((a) => a.snapshot.id === card.question!.item.id).at(-1); return last ? disclose(lib, last.runId, card.question!.item.id, "reveal") : lib; }); } catch { /* the answer is shown either way */ } },
    keep: (card) => {
      const q = card.question;
      if (!q) return change("Keep", [{ id: card.id, set: { proposed: undefined } }]);
      try {
        const item = checkedByLearner(q.item);
        change("Keep the question", [{ id: card.id, set: { proposed: undefined, question: { item } } }]);
        // The first try counts, as it was made before the key was shown.
        if (q.tried) update((lib) => { const b = lib.boards!.find((x) => x.id === board.id)!; return b.cards.some((c) => c.id === card.id && !c.proposed) ? answer(lib, b, item, q.tried!).w : lib; });
      } catch (e) { say((e as Error).message); }
    },
    remove: (ids) => { const n = ids.length; change(n === 1 ? "Remove a card" : `Remove ${n} cards`, ids.map((id) => ({ id, set: { gone: true } }))); setPoints([]); say(n === 1 ? "Removed a card" : `Removed ${n} cards`); },
    retry: (id) => { const job = waiting.find((x) => x.id === id); if (!job) return; const next = { ...job, error: undefined, soFar: "" }; settle(id, next); void run(next, request(job.verb, pointed(job.points), job.said, board.ai)); },
    dismiss: (id) => { settle(id, null); now.current.waiting = now.current.waiting.filter((x) => x.id !== id); void bridge?.stop(id).catch(() => {}); },
    addWord: (word, from) => { if (taken.has(word.text)) return say(`${word.text} is already on the board`); make("Add a word", "word", { word }, from ? [from] : [], "left"); setPoints([]); getSelection()?.removeAllRanges(); },
    addReading,
    newVersion: (card) => {
      const all = places(), home = all.get(card.id)!, id = crypto.randomUUID(), siblings = cards.filter((c) => c.kind === "draft" && c.draft!.ask === card.draft!.ask);
      const place = rounded(freePlace([...all.values()], { x: home.x + home.w + 60, y: home.y, w: home.w, h: home.h }));
      change("New version", [{ id, kind: "draft", set: { place, by: "you", title: card.title, text: card.text, draft: { ...card.draft!, version: Math.max(...siblings.map((c) => c.draft!.version)) + 1 }, from: [{ card: card.id }] } }]);
      setTimeout(() => show([card.id, id]), 60);
    },
    readPicture: async (card) => {
      const read = window.lumenDesktop?.board?.readPicture, src = card.picture!.src;
      if (!read) return;
      setReading((s) => new Set(s).add(card.id));
      try {
        const blob = isRef(src) ? (await getBlob(refHash(src)))?.blob : await (await fetch(src)).blob();
        if (!blob) throw new Error("The picture file is missing.");
        const lines = await read(blob);
        change("Read a picture", [{ id: card.id, set: { picture: { ...card.picture!, lines } } }]);
      } catch (e) { say(`The picture could not be read. ${String((e as Error)?.message ?? e)}`); }
      setReading((s) => { const n = new Set(s); n.delete(card.id); return n; });
    },
    drew: () => setDrew((n) => n + 1),
    next: () => setRound((r) => r && { ...r, at: r.at + 1, answered: false }),
  };
  const stable = useMemo(() => new Proxy({} as Actions, { get: (_, name: string) => (...args: unknown[]) => (actions.current as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args) }), []);

  // ---- Going over the questions ----
  const due = useMemo(() => dueCards(w, board), [w.questionAttempts, board]);
  const startRound = () => {
    const list = dueCards(w, board).map((c) => c.id);
    if (!list.length) return say("Nothing to go over now");
    let runId: string | undefined;
    try { update((lib) => { const saved = lib.questionCollections!.find((c) => c.id === collectionOf(board.id))!, wanted = new Set(board.cards.filter((c) => list.includes(c.id)).map((c) => c.question!.item.id)); const next = startRun(lib, saved, "practice", saved.items.filter((q) => wanted.has(q.id))); runId = next.assessmentRuns!.at(-1)!.id; return next; }); } catch (e) { return say((e as Error).message); }
    setPoints([]); setPanel(null); say(""); setNodes((all) => all.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setRound({ id: crypto.randomUUID(), cards: list, at: 0, right: 0, missed: 0, answered: false, runId });
  };
  const asked = round ? cards.find((c) => c.id === round.cards[round.at]) : undefined;
  useEffect(() => {
    if (!round) return;
    if (round.at < round.cards.length && !asked) return actions.current.next();
    const p = asked && places().get(asked.id);
    if (!p) return;
    // The question and what it came from side by side, when both fit.
    const home = asked!.from?.[0] && places().get(asked!.from[0].card), both = home ? around([home, p])! : p, width = area.current!.clientWidth - 60, zoom = Math.max(0.75, Math.min(1.25, width / both.w)), whole = both.w * zoom <= width + 1;
    void flow.setCenter(whole ? both.x + both.w / 2 : p.x + p.w / 2, p.y + p.h / 2, { zoom: whole ? zoom : Math.min(1, width / p.w), duration: 200 });
  }, [round?.id, round?.at, !asked]);

  // ---- The canvas ----
  useLayoutEffect(() => setNodes((old) => {
    const was = new Map(old.map((n) => [n.id, n]));
    return [...cards.map((card): Node => {
      const prior = was.get(card.id), lines = ink.get(card.id);
      if (prior && prior.data.card === card && prior.data.ink === lines && !prior.dragging) return prior;
      const off = card.kind === "sketch" ? roomOf(lines!) : undefined, position = prior?.dragging ? prior.position : { x: card.place.x + (off?.x ?? 0), y: card.place.y + (off?.y ?? 0) };
      // Only the lines of a sketch can be picked up, so what it was drawn around stays in reach.
      if (off) return { ...prior, id: card.id, type: "card", position, width: off.w, height: off.h, data: { card, ink: lines, off }, zIndex: 1, style: { pointerEvents: "none" } };
      return { ...prior, id: card.id, type: "card", position, width: card.place.w,
        // A guess at its height, so it shows at once and can be typed in. The real one follows.
        initialHeight: heights.current.get(card.id) ?? SIZE[card.kind].h, data: { card, ink: lines }, zIndex: card.kind === "label" ? -1 : 0 };
    }), ...waiting.map((x): Node => { const prior = was.get(x.id); return prior?.data.waiting === x ? prior : { ...prior, id: x.id, type: "waiting", position: prior?.position ?? { x: x.place.x, y: x.place.y }, width: x.place.w, data: { waiting: x } }; })];
  }), [cards, ink, waiting]);
  const onNodesChange = (changes: NodeChange[]) => {
    setNodes((old) => applyNodeChanges(changes, old));
    const ends = changes.filter((c) => c.type === "dimensions" && c.resizing === false);
    if (ends.length) setTimeout(() => change("Resize", now.current.nodes.filter((n) => ends.some((c) => "id" in c && c.id === n.id)).map((n) => ({ id: n.id, set: { place: rounded({ ...n.position, w: n.measured?.width ?? 200, h: 0 }) } }))));
  };
  // A card that grew, such as a question that now shows its answer, moves the ones it would cover.
  // When it is the one in use, the board follows, so its new buttons are never out of sight.
  const pressed = useRef({ id: "", at: 0 });
  const inUse = (id: string) => (pressed.current.id === id && Date.now() - pressed.current.at < 1500) || document.activeElement?.closest<HTMLElement>(".react-flow__node")?.dataset.id === id;
  useEffect(() => {
    const all = places(), moves = new Map<string, number>();
    for (const n of nodes) if ((n.data.card as Card | undefined)?.kind === "sketch") all.delete(n.id);
    for (const n of nodes) {
      const h = n.measured?.height;
      if (!h || n.dragging || !all.has(n.id)) continue;
      const was = heights.current.get(n.id);
      heights.current.set(n.id, h);
      if (was !== undefined && h > was + 2 && inUse(n.id)) reachInto(all.get(n.id)!, Math.min(h, (area.current!.clientHeight - 140) / flow.getZoom()));
      if (was !== undefined && h > was + 2) for (const [id, y] of pushDown(all, n.id, was)) if (cards.some((c) => c.id === id)) moves.set(id, Math.max(y, moves.get(id) ?? -1e9));
    }
    if (moves.size) commit((b) => changeCards(b, [...moves].map(([id, y]) => ({ id, set: { place: { ...b.cards.find((c) => c.id === id)!.place, y: Math.round(y) } } })), device));
  }, [nodes]);

  // Two fingers move the board and a pinch zooms, over cards as well as beside them.
  useEffect(() => {
    const el = area.current!;
    const zoomTo = (x: number, y: number, z: number) => { const v = flow.getViewport(), next = Math.min(2.5, Math.max(0.08, z)), r = el.getBoundingClientRect(), px = x - r.left, py = y - r.top; void flow.setViewport({ x: px - ((px - v.x) / v.zoom) * next, y: py - ((py - v.y) / v.zoom) * next, zoom: next }); };
    const wheel = (e: WheelEvent) => {
      aim.current.until = 0;
      if ((e.target as Element).closest(".bd-panel, .bd-sent, .bd-hover-card")) return;
      e.preventDefault(); e.stopPropagation();
      const unit = e.deltaMode === 1 ? 18 : 1;
      if (e.ctrlKey || e.metaKey) return zoomTo(e.clientX, e.clientY, flow.getZoom() * Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.003)));
      const v = flow.getViewport(), side = e.shiftKey && !e.deltaX;
      void flow.setViewport({ x: v.x - (side ? e.deltaY : e.deltaX) * unit, y: v.y - (side ? 0 : e.deltaY) * unit, zoom: v.zoom });
    };
    // WebKit reports a trackpad pinch as gesture events instead of a wheel with Control.
    let from = 1;
    const begin = (e: Event) => { e.preventDefault(); from = flow.getZoom(); }, pinch = (e: Event) => { e.preventDefault(); const g = e as Event & { scale: number; clientX: number; clientY: number }; zoomTo(g.clientX, g.clientY, from * g.scale); };
    el.addEventListener("wheel", wheel, { passive: false, capture: true }); el.addEventListener("gesturestart", begin); el.addEventListener("gesturechange", pinch);
    return () => { el.removeEventListener("wheel", wheel, true); el.removeEventListener("gesturestart", begin); el.removeEventListener("gesturechange", pinch); };
  }, []);
  const zoomBy = (by: number) => { const r = area.current!.getBoundingClientRect(), v = flow.getViewport(), z = Math.min(2.5, Math.max(0.08, by === 1 ? 1 : v.zoom * by)), px = r.width / 2, py = r.height / 2; void flow.setViewport({ x: px - ((px - v.x) / v.zoom) * z, y: py - ((py - v.y) / v.zoom) * z, zoom: z }, { duration: 120 }); };
  const seeAll = () => show([...places().keys()]);
  const begin = () => {
    const v = lastView(board.id), first = cards.filter((c) => c.kind !== "label" && c.kind !== "sketch").sort((a, b) => a.place.x - b.place.x || a.place.y - b.place.y)[0];
    if (v) void flow.setViewport(v);
    else if (area.current!.clientWidth < 720 && first) { const main = board.cards.find((c) => !c.gone && c.kind === "reading") ?? first, z = Math.min(1, (area.current!.clientWidth - 20) / main.place.w); void flow.setViewport({ x: 10 - main.place.x * z, y: 44 - main.place.y * z, zoom: z }); }
    else if (cards.length) setTimeout(() => { if (!area.current) return; const all = around([...places().values()])!, r = area.current.getBoundingClientRect(), z = Math.min(1, Math.max(0.55, (r.width - 80) / all.w)); void flow.setViewport({ x: Math.max(40, (r.width - all.w * z) / 2) - all.x * z, y: 56 - Math.min(all.y, first?.place.y ?? 0) * z, zoom: z }); }, 40);
  };

  // ---- Pointing ----
  const takeSelection = (more: boolean) => {
    const s = getSelection(), range = s && !s.isCollapsed && s.rangeCount ? s.getRangeAt(0) : null, p: Point | undefined = range && area.current?.contains(range.commonAncestorContainer) ? wordsPicked(range) : undefined;
    if (!p) return false;
    // After you start typing, what you point at next is added instead of starting over.
    setPoints((old) => (more || typed.current) && old.length ? [...old.filter((o) => o.card !== p.card || o.quote !== p.quote || o.before !== p.before), p].slice(-6) : [p]);
    return true;
  };
  const only = points.length === 1 ? points[0] : undefined, onlyCard = only && cards.find((c) => c.id === only.card);
  const hidden = useMemo(() => {
    if (!only?.quote || !onlyCard || !["reading", "answer", "note"].includes(onlyCard.kind) || onlyCard.proposed) return undefined;
    const text = drawnText(onlyCard.id), at = findQuote(text, { quote: only.quote, before: only.before, after: only.after });
    if (!at) return undefined;
    const s = sentenceAt(text, at.start), sentence = text.slice(s.start, s.end), excerpt = rawExcerpt(onlyCard.text ?? "", sentence);
    if (!excerpt || at.end > s.end || (at.end - at.start) / (s.end - s.start) > 0.6) return undefined;
    return { sentence, excerpt, at: { start: at.start - s.start, end: at.end - s.start } };
  }, [only, onlyCard]);
  const pointedWord = useMemo(() => {
    if (!only?.quote || !onlyCard || !/^\p{Script=Han}{1,8}$/u.test(only.quote) || taken.has(only.quote)) return undefined;
    const text = drawnText(onlyCard.id), at = findQuote(text, { quote: only.quote, before: only.before, after: only.after }), f = at && wordAt(text, at.start, dictionary);
    return f && f.start === at.start && f.end === at.end ? asWord(f) : undefined;
  }, [only, onlyCard, dictionary, taken]);
  const clear = () => { setPoints([]); getSelection()?.removeAllRanges(); };
  const at = useMemo(() => {
    const p = points[points.length - 1], home = p && places().get(p.card);
    if (!home) return undefined;
    const range = rangeOf(p), boxes = range ? [...range.getClientRects()] : [];
    if (!boxes.length) return { x: home.x, y: home.y, h: home.h, least: Math.min(home.h, 90) };
    const top = flow.screenToFlowPosition({ x: Math.min(...boxes.map((b) => b.left)), y: Math.min(...boxes.map((b) => b.top)) }), end = flow.screenToFlowPosition({ x: 0, y: Math.max(...boxes.map((b) => b.bottom)) });
    return { x: top.x, y: top.y, h: end.y - top.y };
  }, [points]);

  // ---- The pen ----
  const lastLine = useRef({ ended: 0, box: { x: 0, y: 0, w: 0, h: 0 } as Place, host: "", tied: undefined as ReturnType<typeof tie> | undefined });
  const startPen = () => { clear(); setPanel(null); setEditing(null); setNodes((all) => all.map((n) => (n.selected ? { ...n, selected: false } : n))); setPen("black"); };
  /** Asks what is on the screen as if the pen's sheet weren't over it. */
  const beneath = <T,>(ask: () => T): T => { const el = area.current!.querySelector<SVGElement>(".bd-pen-sheet"); if (el) el.style.pointerEvents = "none"; try { return ask(); } finally { if (el) el.style.pointerEvents = ""; } };
  const sheet: Sheet = {
    draw: (line, began) => {
      const r = area.current!.getBoundingClientRect(), v = flow.getViewport(), zoom = v.zoom, all = now.current.board.cards, color = pen as Exclude<Pen, "eraser">;
      const p = line.map((c, i) => (i % 2 ? (c - r.top - v.y) / zoom : (c - r.left - v.x) / zoom)), box = boxOf(p), last = lastLine.current, there = (id: string) => all.some((c) => c.id === id && !c.gone);
      // Lines that follow each other closely are one piece of writing, so they hold on to the same thing.
      const same = began - last.ended < 1500 && apart(box, last.box) < 48 && there(last.host) ? last : undefined;
      let host = same?.host ?? beneath(() => {
        const count = new Map<string, number>(), step = Math.max(1, Math.floor(line.length / 2 / 12));
        let looked = 0;
        for (let i = 0; i < line.length; i += step * 2, looked++) { const id = document.elementsFromPoint(line[i], line[i + 1]).map((e) => e.closest<HTMLElement>(".react-flow__node")?.dataset.id).find((id) => id && now.current.cards.some((c) => c.id === id && c.kind !== "sketch")); if (id) count.set(id, (count.get(id) ?? 0) + 1); }
        return [...count].find(([, n]) => n * 2 > looked)?.[0];
      });
      const changes: CardChange[] = [];
      if (!host) host = now.current.nodes.filter((n) => (n.data.card as Card | undefined)?.kind === "sketch").map((n) => ({ id: n.id, far: apart(box, { ...n.position, w: n.width ?? 0, h: n.height ?? 0 }) })).sort((a, b) => a.far - b.far).find((n) => n.far < 32)?.id;
      if (!host) { host = crypto.randomUUID(); changes.push({ id: host, kind: "sketch", set: { by: "you", place: { x: Math.round(box.x), y: Math.round(box.y), w: 1, h: 0 } } }); }
      const card = all.find((c) => c.id === host), node = area.current!.querySelector(`.react-flow__node[data-id="${host}"]`), home = card?.place ?? changes[0].set.place!;
      // A flat line is about the words above it, anything else about what is in its middle.
      const flat = box.h * zoom < 14, px = r.left + v.x + (flat ? box.x + Math.min(box.w / 2, 20) : box.x + box.w / 2) * zoom, py = r.top + v.y + (box.y + box.h / 2 - (flat && color !== "marker" ? 11 : 0)) * zoom;
      const tied = same?.tied ?? (card && card.kind !== "sketch" && node ? beneath(() => tie(node, card, px, py)) : { from: { card: host }, at: [0, 0, 0] as [number, number, number] });
      const { points, ...place } = packed(p, 0.4 / zoom), at = (v: number) => Math.round(v * 10) / 10;
      changes.push({ id: crypto.randomUUID(), kind: "ink", set: { by: "you", place: { ...place, x: at(place.x - home.x), y: at(place.y - home.y) }, from: [tied.from], ink: { points: points.slice(0, 40_000), color, size: PENS.find((x) => x.pen === color)!.size, at: tied.at.map(at) as [number, number, number] } } });
      lastLine.current = { ended: Date.now(), box, host, tied };
      change(color === "marker" ? "Highlight" : "Draw", changes);
    },
    rub: (from, to, key) => {
      const zoom = flow.getZoom(), steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 6)), hit: string[] = [], strokes = new Map([...ink.values()].flat().map((s) => [s.id, s.ink!]));
      for (const svg of area.current!.querySelectorAll<SVGSVGElement>(".bd-ink")) {
        const o = svg.getBoundingClientRect();
        for (const path of svg.querySelectorAll<SVGPathElement>("[data-ink]")) {
          const s = strokes.get(path.dataset.ink!), m = path.transform.baseVal.consolidate()?.matrix;
          if (!s || !m) continue;
          for (let i = 0; i <= steps; i++) { const x = from[0] + ((to[0] - from[0]) * i) / steps, y = from[1] + ((to[1] - from[1]) * i) / steps; if (touches(s.points, ((x - o.left) / zoom - m.e) / m.a, ((y - o.top) / zoom - m.f) / m.a, s.size / 2 + 7 / zoom / m.a)) { hit.push(path.dataset.ink!); break; } }
        }
      }
      if (hit.length) change("Erase", hit.map((id) => ({ id, set: { gone: true } })), "rub:" + key);
    },
    move: (from, to, times) => { const v = flow.getViewport(), z = Math.min(2.5, Math.max(0.08, v.zoom * times)); void flow.setViewport({ x: to[0] - ((from[0] - v.x) / v.zoom) * z, y: to[1] - ((from[1] - v.y) / v.zoom) * z, zoom: z }); },
  };

  // ---- Keys, paste and drop ----
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), typing = typingNow(), handled = e.defaultPrevented;
    // Outside of writing, the Mac's web view takes this key as "go back a page", which would close the board.
    if (k === "backspace" && !typing) e.preventDefault();
    if (cmd && k === "z") { if (typing && !(document.activeElement as HTMLElement).closest(".react-flow__pane")) return; e.preventDefault(); return step(e.shiftKey ? "redo" : "undo"); }
    if (cmd && (k === "=" || k === "+")) { e.preventDefault(); return zoomBy(1.25); }
    if (cmd && k === "-") { e.preventDefault(); return zoomBy(0.8); }
    if (cmd && k === "0") { e.preventDefault(); return zoomBy(1); }
    if (typing || cmd || e.altKey || panel || handled) return;
    if (pen) { const want = PENS.find((p) => p.key.toLowerCase() === k)?.pen; if (want) { e.preventDefault(); return setPen(want); } if (k === "escape" || k === "p") { e.preventDefault(); return setPen(null); } return; }
    const selected = nodes.filter((n) => n.selected && cards.some((c) => c.id === n.id));
    if (k === "escape") { if (round) return setRound(null); clear(); return setNodes((all) => all.map((n) => (n.selected ? { ...n, selected: false } : n))); }
    // On a button, these keys belong to the button. The letters below still work, so a press on the bar doesn't switch them off.
    const onButton = !!(e.target as Element).closest?.("button, a, summary, [role=radio]");
    if (!onButton && (k === "backspace" || k === "delete") && selected.length) { e.preventDefault(); return actions.current.remove(selected.map((n) => n.id)); }
    if (!onButton && k.startsWith("arrow") && selected.length) { e.preventDefault(); const by = e.shiftKey ? 60 : 12, dx = k === "arrowleft" ? -by : k === "arrowright" ? by : 0, dy = k === "arrowup" ? -by : k === "arrowdown" ? by : 0; return change("Move", (b) => changeCards(b, selected.map((n) => { const p = b.cards.find((c) => c.id === n.id)!.place; return { id: n.id, set: { place: { ...p, x: p.x + dx, y: p.y + dy } } }; }), device), "nudge"); }
    if (!onButton && k === "enter" && selected.length === 1 && cards.find((c) => c.id === selected[0].id)?.kind === "note") { e.preventDefault(); clear(); return setEditing(selected[0].id); }
    if (e.shiftKey && e.code === "Digit1" && !points.length) { e.preventDefault(); return seeAll(); }
    // Typing right after pointing goes to the box beside it.
    if (points.length && e.key.length === 1 && !(e.key === " " && onButton)) { document.querySelector<HTMLTextAreaElement>(".bd-composer textarea")?.focus({ preventScroll: true }); return; }
    if (k === "n") { e.preventDefault(); return newNote(); }
    if (k === "p" && !round) { e.preventDefault(); return startPen(); }
    if (k === "g") { e.preventDefault(); return startRound(); }
  };
  const pasted = useRef<(e: ClipboardEvent) => void>(() => {});
  pasted.current = (e) => {
    if (typingNow()) return;
    const file = [...(e.clipboardData?.files ?? [])][0], text = e.clipboardData?.getData("text/plain").trim();
    if (file) { e.preventDefault(); return void addFile(file); }
    if (!text) return;
    e.preventDefault();
    if (text.length > 160 || text.includes("\n")) addReading(text, ""); else make("Paste a note", "note", { text });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => keys.current(e), paste = (e: ClipboardEvent) => pasted.current(e);
    window.addEventListener("keydown", key); window.addEventListener("paste", paste);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("paste", paste); };
  }, []);
  const newNote = (from: Point[] = []) => { const id = make("Add a note", "note", { text: "" }, from); setEditing(id); };
  // The Mac menu: "Open document or photo" puts the file on this board, "Quick capture" starts a note.
  const fromMenu = useRef({ addFile, newNote });
  fromMenu.current = { addFile, newNote };
  useEffect(() => {
    const desktop = window.lumenDesktop;
    if (!desktop) return;
    const type = (name: string) => { const e = /\.(png|jpe?g|webp|gif|heic|avif)$/i.exec(name)?.[1].toLowerCase(); return e ? "image/" + (e === "jpg" ? "jpeg" : e) : ""; };
    const stops = [desktop.onFile((f) => void fromMenu.current.addFile(new File([new Uint8Array(f.bytes)], f.name, { type: type(f.name) }))), desktop.onCapture(() => fromMenu.current.newNote())];
    void desktop.ready().catch((e) => say(String(e?.message ?? e)));
    return () => stops.forEach((stop) => stop());
  }, []);

  // The work stays put when the panel beside it opens, folds or is dragged wider.
  useLayoutEffect(() => {
    const el = area.current!;
    let left = el.getBoundingClientRect().left;
    // How much room the tools at the bottom have. They lose their words first, then the zoom goes.
    const room = () => { el.dataset.room = el.clientWidth < 700 ? "little" : el.clientWidth < 1000 ? "some" : "plenty"; };
    room();
    const watch = new ResizeObserver(() => { room(); const now = el.getBoundingClientRect().left; if (now === left) return; const v = flow.getViewport(); void flow.setViewport({ ...v, x: v.x + left - now }); left = now; });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // However it was opened, this is the board to come back to.
  useEffect(() => keepLastBoard(board.id), []);

  // ---- Helpers on this computer ----
  const look = async () => { setLooking(true); try { const b = await helperBridge(); setBridge(() => b); setFound(b ? (await b.find()).filter((x) => x.found).map((x) => x.helper) : []); } catch (e) { say(String((e as Error)?.message ?? e)); } setLooking(false); };
  useEffect(() => { void look(); }, []);
  useEffect(() => { if (!said) return; const t = setTimeout(() => say(""), 6000); return () => clearTimeout(t); }, [said]);

  const threads = useMemo((): Thread[] => [
    ...cards.filter((c) => c.from?.length).map((c) => ({ id: c.id, from: c.from!, by: c.by ?? "you", proposed: !!c.proposed, word: c.kind === "word" })),
    ...waiting.map((x) => ({ id: x.id, from: x.from, by: x.helper, proposed: true, word: false })),
  ], [cards, waiting]);
  const selectedIds = nodes.filter((n) => n.selected).map((n) => n.id).join();
  const lit = useMemo(() => new Set([...(hovered ? [hovered] : []), ...selectedIds.split(",").filter(Boolean), ...(asked ? [asked.id] : [])]), [hovered, selectedIds, asked?.id]);
  const live = useMemo((): Live => ({ w, board, editing, round, canAsk: !aiOff, helpers, reading, canReadPictures }), [w, board, editing, round, aiOff, helpers, reading, canReadPictures]);
  const mask = asked && !round!.answered ? asked.from?.find((f) => f.quote) : undefined;
  const { undo, redo } = history, finished = round && round.at >= round.cards.length;

  return <ActionsContext.Provider value={stable}><LiveContext.Provider value={live}>
    <div ref={area} className="bd-canvas" data-far={zoom < 0.45 || undefined} data-out={zoom < 0.7 || undefined} data-round={round ? "" : undefined} style={{ "--z": zoom } as CSSProperties}
      onPointerDownCapture={(e) => { pressed.current = { id: (e.target as Element).closest<HTMLElement>(".react-flow__node")?.dataset.id ?? "", at: Date.now() }; }}
      onPointerUp={(e) => { if (e.button === 0 && !(e.target as Element).closest(".bd-composer, .bd-panel, .bd-bar, .bd-pen-sheet")) { const more = e.metaKey || e.ctrlKey; setTimeout(() => takeSelection(more)); } }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); for (const f of [...e.dataTransfer.files].slice(0, 10)) void addFile(f); }}>
      <ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes as never} onNodesChange={onNodesChange} minZoom={0.08} maxZoom={2.5} onInit={begin}
        panOnDrag zoomOnScroll={false} zoomOnPinch={false} zoomOnDoubleClick={false} selectionKeyCode="Shift" multiSelectionKeyCode={["Meta", "Control", "Shift"]} deleteKeyCode={null} disableKeyboardA11y nodesConnectable={false} nodesDraggable={!readOnly} nodeDragThreshold={3} elevateNodesOnSelect
        proOptions={{ hideAttribution: false }} onMove={(_, v) => setZoom(v.zoom)} onMoveEnd={(_, v) => keepView(board.id, v)}
        onNodeMouseEnter={(_, n) => setHovered(n.id)} onNodeMouseLeave={() => setHovered(null)}
        onNodeClick={(e, n) => { const t = e.target as Element; if (round || !cards.some((c) => c.id === n.id && c.kind !== "sketch") || t.closest("button, input, textarea, [data-card-text], [data-card-pages], .bd-word") || !getSelection()?.isCollapsed || e.shiftKey || e.metaKey) return; setPoints((old) => typed.current && old.length ? [...old.filter((p) => p.card !== n.id), { card: n.id }] : [{ card: n.id }]); }}
        onNodeDragStart={() => setPoints([])} onNodeDragStop={(_, __, moved) => change(moved.length === 1 ? "Move a card" : `Move ${moved.length} cards`, moved.map((n) => ({ id: n.id, set: { place: placeOf(n) } })))}
        onSelectionDragStop={(_, moved) => change(`Move ${moved.length} cards`, moved.map((n) => ({ id: n.id, set: { place: placeOf(n) } })))}
        onPaneClick={() => { clear(); setPanel(null); }}
        onDoubleClick={(e) => { if (!(e.target as Element).classList.contains("react-flow__pane")) return; const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }), id = crypto.randomUUID(); heights.current.set(id, 60); change("Add a note", [{ id, kind: "note", set: { by: "you", text: "", place: rounded({ x: p.x - 20, y: p.y - 20, w: SIZE.note.w, h: 0 }) } }]); setEditing(id); }}>
        <Background variant={BackgroundVariant.Dots} gap={28} size={1.4} />
        <Threads threads={threads} nodes={nodes} lit={lit} points={points} hide={mask} texts={texts + pagesDrawn} />
      </ReactFlow>

      <InBar><div className="bd-bar bd-top">
        <button className="bd-icon" aria-label={undo.length ? `Take back: ${undo[undo.length - 1].says.toLowerCase()}` : "Nothing to take back"} data-keys="⌘Z" disabled={!undo.length} onClick={() => step("undo")}><Undo2 size={16} aria-hidden /></button>
        <button className="bd-icon" aria-label={redo.length ? `Do again: ${redo[redo.length - 1].says.toLowerCase()}` : "Nothing to do again"} data-keys="⇧⌘Z" disabled={!redo.length} onClick={() => step("redo")}><Redo2 size={16} aria-hidden /></button>
        <button className="bd-ai" data-opens-panel aria-expanded={panel === "ai"} data-on={!aiOff || undefined} onClick={() => setPanel(panel === "ai" ? null : "ai")}>{aiOff === "app" || aiOff === "board" ? "AI off" : aiOff === "none" ? "No AI app" : board.ai === "feedback" ? <>AI: feedback<span className="bd-wide"> only</span></> : "AI: full"}</button>
        <button className="bd-icon" aria-label="Board options" data-opens-panel aria-expanded={panel === "boards"} onClick={() => setPanel(panel === "boards" ? null : "boards")}><Ellipsis size={16} aria-hidden /></button>
      </div></InBar>
      {pen && <><PenSheet pen={pen} zoom={zoom} sheet={sheet} /><PenBar pen={pen} pick={setPen} done={() => setPen(null)} /></>}
      {!round && !pen && <div className="bd-bar" data-at="bottom" role="toolbar" aria-label="Add to the board">
        <button data-keys="N" data-tip="Write a note" onClick={() => newNote()}><StickyNote size={16} aria-hidden /> <span>Note</span></button>
        <button data-opens-panel data-tip="Reading: paste a text or bring one from the library" aria-expanded={panel === "reading"} onClick={() => setPanel(panel === "reading" ? null : "reading")}><BookOpenText size={16} aria-hidden /> <span>Reading</span></button>
        <button data-tip="Picture: or paste a screenshot anywhere" onClick={chooseFile}><FileImage size={16} aria-hidden /> <span>Picture</span></button>
        <button data-tip="Draft: something longer you are writing" onClick={() => { const id = make("Add a draft", "draft", { text: "", draft: { ask: "", unit: "words", version: 1 } }); setTimeout(() => show([id]), 60); }}><PenLine size={16} aria-hidden /> <span>Draft</span></button>
        <button data-keys="P" data-tip="Pen: draw on anything" onClick={startPen}><Pencil size={16} aria-hidden /> <span>Pen</span></button>
        {(looked.length > 0 || taken.size > 0) && <button data-opens-panel aria-expanded={panel === "words"} data-tip="Words: the ones you stopped on" onClick={() => setPanel(panel === "words" ? null : "words")}><i lang="zh" aria-hidden>词</i> <span>Words</span>{looked.some((x) => !taken.has(x.text)) && <b>{looked.filter((x) => !taken.has(x.text)).length}</b>}</button>}
        <button className="bd-go" data-keys="G" disabled={!due.length} data-tip={due.length ? "Answer your questions one by one" : "Hide some words or keep a question first"} onClick={startRound}><Play size={15} aria-hidden /> Go over{due.length > 0 && <b>{due.length}</b>}</button>
      </div>}
      {round && <div className="bd-bar bd-round" data-at="bottom" role="status">{finished
        ? <><b>{round.right} right, {round.missed} missed</b><span>{round.missed ? "The missed ones come first next time." : ""}</span><button className="bd-go" autoFocus onClick={() => setRound(null)}>Done</button></>
        : <><b>{round.at + 1} of {round.cards.length}</b><progress value={round.at} max={round.cards.length} aria-label="Progress" /><button onClick={() => actions.current.next()}>{round.answered ? "Next" : "Skip"}</button><button className="bd-icon" aria-label="Stop" data-keys="Esc" onClick={() => setRound(null)}><X size={16} aria-hidden /></button></>}</div>}
      <div className="bd-bar" data-at="bottom-right"><button className="bd-icon" aria-label="Zoom out" data-keys="⌘−" onClick={() => zoomBy(0.8)}><Minus size={15} aria-hidden /></button><button className="bd-zoom" data-tip="Back to full size" data-keys="⌘0" onClick={() => zoomBy(1)}>{Math.round(zoom * 100)}%</button><button className="bd-icon" aria-label="Zoom in" data-keys="⌘+" onClick={() => zoomBy(1.25)}><Plus size={15} aria-hidden /></button><button className="bd-icon" aria-label="See everything" data-keys="⇧1" onClick={seeAll}><Maximize size={15} aria-hidden /></button></div>
      {!cards.length && !waiting.length && <div className="bd-empty"><p>Paste something to read, or drop a file here.</p><p className="bd-quiet">Double-click anywhere to write.</p></div>}

      {points.length > 0 && at && !round && <Composer points={points} cards={cards} at={at} pointed={pointed} chosen={chosen} choose={(h) => { setPicked(h); keepPicked(h); }} aiOff={aiOff} setUp={() => { clear(); setPanel("ai"); }} onText={(t) => { typed.current = t; }}
        hide={hidden && (() => { make("Hide words", "question", { question: { item: hideWords(sourceFor(w, board, onlyCard!, hidden.excerpt), hidden.sentence, hidden.at) } }, [only!]); clear(); })}
        word={pointedWord && (() => actions.current.addWord(pointedWord, only))}
        note={(text) => { make("Keep a note", "note", { text }, points); clear(); }} />}
      <WordHover area={area} cards={cards} dictionary={dictionary} taken={taken} quiet={points.length > 0 || !!round || !!panel || !!pen} onLooked={(word) => setLooked((all) => { if (all.some((x) => x.text === word.text)) return all; const next = [...all, word]; keepLookedUp(board.id, next); return next; })} />
      {panel === "boards" && <BoardsPanel folder={shared && <SharedPart shared={shared} />} w={w} board={board} open={open} add={add} close={() => setPanel(null)} addSamples={sampleBoards().some((s) => !w.boards?.some((b) => b.id === s.id && !b.gone)) ? () => update(withSamples) : undefined}
        rename={(title) => change("Rename the board", (b) => changeBoard(b, { title }, device))} remove={() => { if (commit((b) => changeBoard(b, { gone: true }, device))) open(); }} restore={(id) => { update((lib) => { const b = lib.boards!.find((x) => x.id === id)!; return put(lib, changeBoard(b, { gone: undefined }, device)); }); open(id); }} />}
      {panel === "ai" && <AIPanel on={w.preferences.aiEnabled} turn={(on) => update((lib) => ({ ...lib, preferences: { ...lib.preferences, aiEnabled: on } }))} level={board.ai} setLevel={(ai) => change("Change what AI may do", (b) => changeBoard(b, { ai }, device))} found={helpers} looking={looking} look={look} close={() => setPanel(null)} />}
      {panel === "reading" && <ReadingPanel w={w} add={(text, title, source, printed) => addReading(text, title, undefined, source, printed)} file={chooseFile} close={() => setPanel(null)} />}
      {panel === "words" && <WordsPanel words={looked} taken={taken} close={() => setPanel(null)} clear={() => { setLooked([]); keepLookedUp(board.id, []); }} add={(words) => words.forEach((x) => { const card = cards.find((c) => c.kind === "reading" && drawnText(c.id).includes(x.sentence || x.text)); if (!card) return actions.current.addWord(x); const text = drawnText(card.id), i = text.indexOf(x.text, Math.max(0, text.indexOf(x.sentence ?? ""))); actions.current.addWord(x, i < 0 ? { card: card.id } : { card: card.id, ...quoteAt(text, i, i + x.text.length) }); })} />}
      {said && <p className="bd-said" role="status">{said}{undo.length > 0 && said.startsWith("Removed") && <button className="bd-small" onClick={() => step("undo")}>Undo</button>}</p>}
    </div>
  </LiveContext.Provider></ActionsContext.Provider>;
}
