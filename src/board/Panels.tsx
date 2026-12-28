import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, FileText, Plus, Trash2, X } from "lucide-react";
import type { Workspace } from "../model";
import { readingOf } from "../pdf-text";
import { nameOfHelper, type Helper } from "./agents";
import type { AIHelp, Board, WordData } from "./model";
import { round } from "./questions";

export function Panel({ title, close, children, side = "bottom" }: { title: string; close: () => void; children: ReactNode; side?: "bottom" | "top" | "right" }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("[data-first], textarea, input, button")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    const press = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !(e.target as Element).closest("[data-opens-panel]")) close(); };
    window.addEventListener("keydown", key, true); window.addEventListener("pointerdown", press);
    return () => { window.removeEventListener("keydown", key, true); window.removeEventListener("pointerdown", press); if (before?.isConnected) before.focus(); };
  }, []);
  return <div ref={box} className="bd-panel" data-side={side} role="dialog" aria-label={title}>
    <header><h2>{title}</h2><button className="bd-icon" aria-label="Close" onClick={close}><X size={16} aria-hidden /></button></header>
    {children}
  </div>;
}

export function BoardsPanel({ w, board, open, add, addSamples, rename, remove, restore, close, folder }: { w: Workspace; board?: Board; open: (id: string) => void; add: (title: string) => void; addSamples?: () => void; rename: (title: string) => void; remove: () => void; restore: (id: string) => void; close: () => void; folder?: ReactNode }) {
  const boards = (w.boards ?? []).filter((b) => !b.gone), removed = (w.boards ?? []).filter((b) => b.gone), [title, setTitle] = useState("");
  return <Panel title="Your boards" close={close} side="top">
    <ul className="bd-list">{boards.map((b) => { const due = round(w, b).length; return <li key={b.id}><button data-first={b.id === board?.id || undefined} aria-current={b.id === board?.id || undefined} onClick={() => { open(b.id); close(); }}><span>{b.title}</span>{due > 0 && <small>{due} to go over</small>}{b.id === board?.id && <Check size={14} aria-hidden />}</button></li>; })}</ul>
    <form className="bd-row" onSubmit={(e) => { e.preventDefault(); if (title.trim()) { add(title.trim()); close(); } }}><input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Name of a new board" placeholder="Name a new board" maxLength={200} /><button className="bd-small" disabled={!title.trim()}><Plus size={14} aria-hidden /> Add</button></form>
    {addSamples && <button className="bd-link" onClick={() => { addSamples(); close(); }}>Add the sample boards</button>}
    {board && <><h3>{board.title}</h3><div className="bd-row"><input key={board.id} defaultValue={board.title} aria-label="Rename this board" maxLength={200} onBlur={(e) => { const t = e.target.value.trim(); if (t && t !== board.title) rename(t); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      <button className="bd-small" onClick={() => { remove(); close(); }}><Trash2 size={13} aria-hidden /> Remove</button></div></>}
    {removed.length > 0 && <><h3>Removed</h3><ul className="bd-list">{removed.map((b) => <li key={b.id}><button onClick={() => { restore(b.id); close(); }}><span>{b.title}</span><small>Bring back</small></button></li>)}</ul></>}
    {folder}
  </Panel>;
}

const levels: { id: AIHelp; name: string; says: string }[] = [
  { id: "off", name: "Off", says: "Nothing on this board can be sent." },
  { id: "feedback", name: "Feedback only", says: "Hints, questions and comments. No answers and no rewriting." },
  { id: "full", name: "Full", says: "Also explains things and answers questions." },
];
export function AIPanel({ on, turn, level, setLevel, found, looking, look, close }: { on: boolean; turn: (on: boolean) => void; level: AIHelp; setLevel: (l: AIHelp) => void; found: Helper[]; looking: boolean; look: () => void; close: () => void }) {
  return <Panel title="AI on this board" close={close} side="right">
    {!on ? <>
      <p>Everything here works without it. If you turn it on, nothing is sent until you press a button, and you can read exactly what goes out.</p>
      <ul className="bd-notes"><li>What you point at goes to that company, through the app you already signed in to. Lumen never sees your sign-in.</li><li>It uses your own plan there.</li><li>It can be wrong, so its cards wait until you keep them.</li><li>Your course may have its own rules about AI.</li></ul>
      <button className="bd-small bd-go" data-first onClick={() => turn(true)}>Turn on AI</button>
    </> : <>
      <div className="bd-levels" role="radiogroup" aria-label="What AI may do on this board">{levels.map((l) => <button key={l.id} role="radio" aria-checked={level === l.id} onClick={() => setLevel(l.id)}><b>{l.name}</b><span>{l.says}</span></button>)}</div>
      <h3>Helpers on this computer</h3>
      {found.length ? <p>{found.map((h) => nameOfHelper[h]).join(", ")}</p> : <p>{looking ? "Looking…" : "None found. Lumen can use Claude Code, the ChatGPT app and Gemini CLI, once one is installed here and you have signed in to it yourself."}</p>}
      <div className="bd-row"><button className="bd-small" onClick={look} disabled={looking}>Look again</button><button className="bd-small" onClick={() => turn(false)}>Turn off AI everywhere</button></div>
    </>}
  </Panel>;
}

export function ReadingPanel({ w, add, file, close }: { w: Workspace; add: (text: string, title: string, source?: { id: string; revision: string }, printed?: boolean) => void; file: () => void; close: () => void }) {
  const [text, setText] = useState(""), [title, setTitle] = useState(""), [search, setSearch] = useState("");
  const items = useMemo(() => [
    ...w.sources.filter((s) => !s.missing && !s.id.startsWith("board:")).flatMap((s) => { const r = s.revisions.find((x) => x.id === s.current); return r?.text.trim() ? [{ key: s.id, title: s.title, revision: r, source: { id: s.id, revision: r.id }, at: r.created }] : []; }),
    ...w.notes.filter((n) => n.body.trim()).map((n) => ({ key: n.id, title: n.title, revision: { text: n.body, extraction: undefined }, source: undefined, at: n.updated })),
  ].sort((a, b) => b.at - a.at), [w.sources, w.notes]);
  const shown = items.filter((i) => i.title.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 40);
  return <Panel title="Add a reading" close={close}>
    <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Name" placeholder="Name (optional)" maxLength={300} />
    <textarea data-first value={text} onChange={(e) => setText(e.target.value)} aria-label="Text" placeholder="Paste text here" rows={5} />
    <div className="bd-row"><button className="bd-small bd-go" disabled={!text.trim()} onClick={() => { add(text.trim(), title.trim()); close(); }}>Put it on the board</button><button className="bd-small" onClick={file}><FileText size={14} aria-hidden /> Choose a file</button></div>
    {items.length > 0 && <><h3>Already in Lumen</h3>{items.length > 6 && <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search your sources and notes" placeholder="Search" />}
      <ul className="bd-list">{shown.map((i) => <li key={i.key}><button onClick={() => { add(readingOf(i.revision), i.title, i.source, i.revision.extraction?.adapter === "pdfjs"); close(); }}><span>{i.title}</span></button></li>)}</ul></>}
  </Panel>;
}

export function WordsPanel({ words, taken, add, clear, close }: { words: WordData[]; taken: ReadonlySet<string>; add: (words: WordData[]) => void; clear: () => void; close: () => void }) {
  const left = words.filter((x) => !taken.has(x.text));
  return <Panel title="Words you stopped on" close={close}>
    {words.length ? <ul className="bd-list bd-words">{words.map((x) => <li key={x.text}><button disabled={taken.has(x.text)} onClick={() => add([x])}><b lang="zh">{x.text}</b><span>{x.reading}</span><small>{x.meaning}</small>{taken.has(x.text) ? <Check size={14} aria-label="On the board" /> : <Plus size={14} aria-hidden />}</button></li>)}</ul> : <p>Rest the pointer on a Chinese word for a second and it shows up here.</p>}
    {words.length > 0 && <div className="bd-row"><button className="bd-small bd-go" disabled={!left.length} onClick={() => { add(left); close(); }}>Make {left.length === 1 ? "1 card" : `${left.length} cards`}</button><button className="bd-small" onClick={clear}>Clear the list</button></div>}
  </Panel>;
}
