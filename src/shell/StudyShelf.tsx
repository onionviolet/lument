import { useEffect, useRef, useState } from "react";
import { BookOpenText, Layers, Menu, Plus, RotateCcw, Search, Settings, Wrench } from "lucide-react";
import type { Navigation } from "../course-workspace";
import type { Page, SetData, Workspace } from "../model";
import { courseIndex } from "../course-index";
import { placeKey, placeLabel } from "./study-shell";
import "./study-shell.css";

// The trial shell's only navigation: what you were doing, then the material
// itself. Everything that sets up or looks after the workspace sits behind
// Workshop at the foot of the shelf.
export function StudyShelf({
  w, here, places, enabled, dueCards, dueQuestions, backup, readerAvailable, theme,
  openPlace, openCourse, openSet, flipSet, openPage, reviewCards, reviewQuestions, search, capture, toggleTheme, classic,
}: {
  w: Workspace;
  here?: Navigation;
  places: Navigation[];
  enabled: boolean;
  dueCards: number;
  dueQuestions: number;
  backup: { stale: boolean; label: string };
  readerAvailable: boolean;
  theme: string;
  openPlace: (n: Navigation) => void;
  openCourse: (id: string) => void;
  openSet: (s: SetData) => void;
  flipSet: (s: SetData) => void;
  openPage: (p: Page) => void;
  reviewCards: () => void;
  reviewQuestions: () => void;
  search: () => void;
  capture: () => void;
  toggleTheme: () => void;
  classic: () => void;
}) {
  const [workshop, setWorkshop] = useState(false);
  // Phone: the shelf is a drawer over the page, closed whenever you arrive somewhere.
  const [drawer, setDrawer] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const hereKey = here ? placeKey(here) : "";
  // Where you were before this page; the open page is already in front of you.
  const others = places.filter(p => placeKey(p) !== hereKey);
  useEffect(() => { setDrawer(false); }, [hereKey, w.preferences.theme]);
  useEffect(() => {
    if (!drawer) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || workshop) return;
      setDrawer(false);
      document.querySelector<HTMLButtonElement>(".shelf-toggle")?.focus();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [drawer, workshop]);
  const hereLabel = here ? placeLabel(w, here).title : "Lumen";
  useEffect(() => {
    if (!workshop) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof MouseEvent && menu.current?.contains(event.target as Node)) return;
      setWorkshop(false);
      if (event instanceof KeyboardEvent) document.getElementById("shelf-workshop")?.focus();
    };
    document.addEventListener("keydown", close);
    document.addEventListener("mousedown", close);
    return () => { document.removeEventListener("keydown", close); document.removeEventListener("mousedown", close); };
  }, [workshop]);
  // Your own material first; samples only while you have none of your own.
  const index = courseIndex(w);
  const ownSets = w.sets.filter(s => !s.archived && !s.demo);
  const sets = (ownSets.length ? ownSets : w.sets.filter(s => !s.archived)).sort((a, b) => b.updated - a.updated);
  const courses = index.courses;
  const tool = (label: string, page: Page, note?: string) => <li role="none"><button role="menuitem" onClick={() => { setWorkshop(false); openPage(page); }}>
    {label}{note && <small>{note}</small>}
  </button></li>;

  return <>
  <div className="shelf-bar">
    <button className="quiet shelf-toggle" aria-expanded={drawer} aria-controls="workspace-sidebar" onClick={() => setDrawer(open => !open)}>
      <Menu size={18} aria-hidden="true" /> Shelf
    </button>
    <span className="shelf-bar-here">{hereLabel}</span>
    <button className="quiet icon" disabled={!enabled} onClick={search} aria-label="Find"><Search size={18} /></button>
  </div>
  {drawer && <div className="shelf-scrim" onClick={() => setDrawer(false)} />}
  <nav className={"shelf" + (drawer ? " open" : "")} id="workspace-sidebar" aria-label="Your material">
    <div className="shelf-top">
      <span className="shelf-brand">Lumen.</span>
      <button className="quiet shelf-find" disabled={!enabled} onClick={search} aria-keyshortcuts="Meta+K" data-keys="⌘K">
        <Search size={16} aria-hidden="true" /> Find
      </button>
      <button className="quiet icon" disabled={!enabled} onClick={capture} aria-label="Add material"><Plus size={18} /></button>
    </div>

    {(dueCards > 0 || dueQuestions > 0) && <div className="shelf-due" role="group" aria-label="Due today">
      {dueCards > 0 && <button disabled={!enabled} onClick={reviewCards}><RotateCcw size={15} aria-hidden="true" /> {dueCards} cards due</button>}
      {dueQuestions > 0 && <button disabled={!enabled} onClick={reviewQuestions}><RotateCcw size={15} aria-hidden="true" /> {dueQuestions} questions due</button>}
    </div>}

    {others.length > 0 && <section aria-labelledby="shelf-continue">
      <h2 id="shelf-continue">Continue</h2>
      <ul>{others.slice(0, 3).map(p => {
        const label = placeLabel(w, p);
        const key = placeKey(p);
        return <li key={key}><button className="shelf-place" aria-current={key === hereKey ? "location" : undefined} disabled={!enabled} onClick={() => openPlace(p)}>
          <b>{label.title}</b><small>{label.where}</small>
        </button></li>;
      })}</ul>
    </section>}

    <section aria-labelledby="shelf-lessons">
      <h2 id="shelf-lessons">Lessons</h2>
      <ul>
        <li><button aria-current={hereKey === "file-study" ? "location" : undefined} disabled={!enabled} onClick={() => openPage("file-study")}>
          <Layers size={15} aria-hidden="true" /> Study lab lessons</button></li>
        {readerAvailable && <li><button aria-current={hereKey === "reader" ? "location" : undefined} disabled={!enabled} onClick={() => openPage("reader")}>
          <BookOpenText size={15} aria-hidden="true" /> Lesson reader</button></li>}
      </ul>
    </section>

    {courses.length > 0 && <section aria-labelledby="shelf-courses">
      <h2 id="shelf-courses">Courses</h2>
      <ul>{courses.map(c => <li key={c.id}>
        <button aria-current={hereKey === "course:" + c.id ? "location" : undefined} disabled={!enabled} onClick={() => openCourse(c.id)}>{c.title}</button>
      </li>)}</ul>
    </section>}

    <section aria-labelledby="shelf-sets">
      <h2 id="shelf-sets">Card sets</h2>
      <ul>{sets.slice(0, 8).map(s => <li key={s.id} className="shelf-set">
        <button className="shelf-place" aria-current={hereKey === "set:" + s.id ? "location" : undefined} disabled={!enabled} onClick={() => openSet(s)}>
          <b>{s.title}</b>{index.ofSet.get(s.id) && index.ofSet.get(s.id)!.title !== s.title && <small>{index.ofSet.get(s.id)!.title}</small>}
        </button>
        <button className="shelf-flip" disabled={!enabled} onClick={() => flipSet(s)} aria-label={"Flip cards in " + s.title} data-tip="Flip through every card">Flip</button>
      </li>)}</ul>
      <button className="quiet small shelf-all" disabled={!enabled} onClick={() => openPage("sets")}>All sets and folders ({w.sets.length})</button>
    </section>

    <section aria-labelledby="shelf-reading">
      <h2 id="shelf-reading">Reading and questions</h2>
      <ul>
        <li><button aria-current={hereKey.startsWith("source:") ? "location" : undefined} disabled={!enabled} onClick={() => openPage("sources")}>Readings and notes</button></li>
        <li><button aria-current={hereKey.startsWith("quiz:") ? "location" : undefined} disabled={!enabled} onClick={() => openPage("quiz")}>Question practice</button></li>
      </ul>
    </section>

    <div className="shelf-foot" ref={menu}>
      <button id="shelf-workshop" className="quiet shelf-workshop" aria-haspopup="menu" aria-expanded={workshop} aria-controls="shelf-workshop-menu"
        onClick={() => setWorkshop(open => !open)}>
        <Wrench size={16} aria-hidden="true" /> Workshop
        {backup.stale && <span className="shelf-dot" role="img" aria-label={backup.label} />}
      </button>
      {workshop && <ul id="shelf-workshop-menu" role="menu" aria-label="Workshop" className="shelf-menu"
        ref={list => { list?.querySelector<HTMLButtonElement>("button")?.focus(); }}
        onKeyDown={event => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
          const at = items.indexOf(document.activeElement as HTMLButtonElement);
          items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        }}>
        {tool("Settings and backup", "settings", backup.label)}
        {tool("Progress and history", "stats")}
        {tool("Make questions", "questions")}
        {tool("Study guides", "guides")}
        {tool("All courses", "courses")}
        {tool("Learning studio", "ai")}
        {tool("Recently deleted", "trash")}
        {tool("Today overview", "home")}
        <li role="separator" />
        <li role="none"><button role="menuitem" onClick={() => { setWorkshop(false); toggleTheme(); }}>{theme === "light" ? "Dark theme" : "Light theme"}</button></li>
        <li role="none"><button role="menuitem" onClick={classic}><Settings size={14} aria-hidden="true" /> Classic layout</button></li>
      </ul>}
    </div>
  </nav>
  </>;
}
