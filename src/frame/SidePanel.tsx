// The left panel. Pick a course at the top and see what is in it below, with the thing you have open marked.
// It is Onlook's pages-then-designs panel, for courses and what you study in them.
import { useMemo, useState, type ReactNode } from "react";
import { FolderClosed, Plus } from "lucide-react";
import type { Course, Folder, Workspace } from "../model";
import type { Navigation } from "../course-workspace";
import { alphabeticalCourses, courseResources, noteText } from "../course-workspace";
import type { CourseIndex } from "../course-index";
import type { CourseTab } from "../course-tabs";
import { boardsInOrder } from "../board/Tiles";
import { dropTarget, type MenuItem, type useContextMenu } from "../organize";
import { peeks } from "../today";
import { kindOf, courseOf } from "./places";
import { tabKey } from "./tabs";
import { kindIcon } from "./TabStrip";

const FEW = 10;
interface Item { title: string; at: Navigation; open: () => void; drag?: string }
interface Group { name: string; count?: number; section?: CourseTab; page?: () => void; items: Item[] }

export function SidePanel({ w, index, here, section, courseId, pins, enabled, menu, folders, open, openCourse, openSection, openAll, openLoose, addBoard, addReading, pin, rename, remove, newFolder, openFolder, folderItems }: {
  w: Workspace; index: CourseIndex; here: Navigation; /** The open section of the open course. */ section?: CourseTab; courseId?: string; pins: string[]; enabled: boolean; menu: ReturnType<typeof useContextMenu>;
  /** The page for card sets is open, so its folders are worth the room. */
  folders: boolean;
  open: (n: Navigation) => void; openCourse: (id: string) => void; openSection: (c: Course, section: CourseTab) => void; openAll: () => void; openLoose: (page: "sources" | "sets" | "quiz") => void;
  addBoard: () => void; addReading: () => void; pin: (c: Course) => void; rename: (c: Course) => void; remove: (c: Course) => void;
  newFolder: () => void; openFolder: (id: string) => void; folderItems: (f: Folder) => MenuItem[];
}) {
  const [loose, setLoose] = useState(false), [more, setMore] = useState<ReadonlySet<string>>(new Set());
  const ordered = alphabeticalCourses(w.courses), pinned = ordered.filter((c) => pins.includes(c.id)), own = ordered.filter((c) => !c.demo && !pins.includes(c.id)), samples = ordered.filter((c) => c.demo && !pins.includes(c.id));
  const course = w.courses.find((c) => c.id === courseId), key = tabKey(here), boards = useMemo(() => boardsInOrder(w), [w.boards]);
  const boardItem = (b: { id: string; title: string }): Item => ({ title: b.title || "Board", at: { page: "board", boardId: b.id }, open: () => open({ page: "board", boardId: b.id }) });
  const runs = (w.assessmentRuns ?? []).filter((r) => r.submitted === undefined && r.mode === "practice").slice(-4).reverse();
  const things = useMemo(() => {
    if (course) return courseResources(w, course);
    if (!loose) return undefined;
    const filed = new Set(w.courses.flatMap((c) => courseResources(w, c).notes.map((n) => n.id)));
    return { sources: w.sources.filter((s) => !index.ofSource.has(s.id)), sets: w.sets.filter((s) => !s.archived && !index.ofSet.has(s.id)), collections: (w.questionCollections ?? []).filter((c) => !index.ofCollection.has(c.id)), notes: w.notes.filter((n) => !filed.has(n.id)) };
  }, [w.courses, w.sets, w.sources, w.notes, w.questionCollections, w.guides, w.artifacts, course, loose, index]);
  const hasLoose = w.sets.some((s) => !s.archived && !index.ofSet.has(s.id)) || w.sources.some((s) => !index.ofSource.has(s.id));
  const inside = (id: string) => (course ? { courseId: course.id } : {}), guide = course && w.guides?.find((g) => g.courseId === course.id);
  // A bare highlight is only in its reading.
  const written = things?.notes.filter((n) => !n.excerpt || noteText(n)) ?? [];
  const groups: Group[] = things ? [
    ...(guide ? [{ name: "Guide", section: "Guide" as const, items: [] }] : []),
    { name: "Readings", section: "Readings", page: () => openLoose("sources"), count: things.sources.length, items: things.sources.map((s) => ({ title: s.title, at: { page: "sources", sourceId: s.id, ...inside(s.id) }, open: () => open({ page: "sources", sourceId: s.id, ...inside(s.id) }) })) },
    ...(written.length ? [{ name: "Notes", section: "Readings" as const, page: () => openLoose("sources"), count: written.length, items: written.sort((a, b) => b.updated - a.updated).map((n) => ({ title: n.title, at: { page: "sources", noteId: n.id, sourceId: n.sourceId }, drag: n.id, open: () => open({ page: "sources", noteId: n.id, sourceId: n.sourceId, sourceRevision: n.sourceRevision, sourcePage: n.sourcePage, ...inside(n.id) }) })) }] : []),
    { name: "Cards", section: "Cards", page: () => openLoose("sets"), count: things.sets.length, items: things.sets.map((s) => ({ title: s.title, at: { page: "set", selected: s.id }, open: () => open({ page: "set", selected: s.id, ...inside(s.id) }) })) },
    { name: "Questions", section: "Quizzes", page: () => openLoose("quiz"), count: things.collections.reduce((n, c) => n + c.items.length, 0), items: runs.filter((r) => things.collections.some((c) => c.id === r.collectionId)).map((r) => ({ title: r.title, at: { page: "quiz", quizRunId: r.id }, open: () => open({ page: "quiz", quizRunId: r.id }) })) },
    ...(course ? [{ name: "Boards", items: boards.filter((b) => courseOf(w, index, { page: "board", boardId: b.id })?.id === course.id).map(boardItem) }].filter((g) => g.items.length) : []),
  ] : [];
  // A note on a reading shares its tab, and only the reading is the open one then.
  const isOpen = ({ at }: Item) => tabKey(at) === key && (!at.noteId || at.noteId === here.noteId);
  const line = (item: Item) => {
    const Icon = kindIcon[kindOf(item.at)], now = isOpen(item);
    return <li key={tabKey(item.at) + item.title}><button className="tree-item" aria-current={now ? "page" : undefined} disabled={!enabled} onClick={item.open}><Icon size={14} aria-hidden /><span>{item.title}</span></button></li>;
  };
  const list = (name: string, items: Item[]) => items.length > 0 && <ul role="list" aria-label={name}>
    {items.filter((x, i) => more.has(name) || i < FEW || isOpen(x)).map(line)}
    {items.length > FEW && <li><button className="tree-more" aria-expanded={more.has(name)} onClick={() => setMore((m) => { const next = new Set(m); if (!next.delete(name)) next.add(name); return next; })}>{more.has(name) ? "Show fewer" : `${items.length - FEW} more`}</button></li>}
  </ul>;
  const courseItems = (c: Course): MenuItem[] => [
    { label: "Open readings", action: () => openSection(c, "Readings") },
    { label: pins.includes(c.id) ? "Unpin course" : "Pin course", action: () => pin(c) },
    { label: "Rename course", action: () => rename(c) },
    { label: "Delete course", danger: true, action: () => remove(c) },
  ];
  const courseRow = (c: Course) => <li key={c.id} className="tree-row" {...dropTarget("course:" + c.id, "note")}>
    <button className="tree-course" aria-current={c.id === courseId ? "true" : undefined} data-tip={peeks(w).course(c)} data-warm-page="courses" data-warm-course={c.id} disabled={!enabled} onClick={() => { setLoose(false); openCourse(c.id); }} {...menu.keys(c.title, () => courseItems(c))}><span>{c.title}</span></button>
    {menu.trigger(c.title, () => courseItems(c))}
  </li>;
  const caption = (text: string, rows: ReactNode) => rows && <><h3>{text}</h3><ul role="list">{rows}</ul></>;
  return <aside id="workspace-sidebar" className="side-panel" aria-label="Courses and boards">
    <section aria-label="Your courses">
      <header><h2>Courses</h2><button className="tree-all" data-warm-page="courses" aria-current={here.page === "courses" && !here.courseId ? "page" : undefined} disabled={!enabled} onClick={openAll}>All courses</button></header>
      {pinned.length > 0 && caption("Pinned", pinned.map(courseRow))}
      {own.length > 0 && <ul role="list">{own.map(courseRow)}</ul>}
      {samples.length > 0 && (own.length + pinned.length ? caption("Samples", samples.map(courseRow)) : <ul role="list">{samples.map(courseRow)}</ul>)}
      {hasLoose && <ul role="list"><li><button className="tree-course" aria-current={!course && loose ? "true" : undefined} aria-expanded={!course && loose} disabled={!enabled} onClick={() => { if (course) { setLoose(true); openAll(); } else setLoose(!loose); }}><span>Not in a course</span></button></li></ul>}
    </section>
    {things && <section aria-label={course?.title ?? "Not in a course"}>
      <header><h2>{course?.title ?? "Not in a course"}</h2></header>
      {groups.map((g) => <div className="tree-group" key={g.name}>
        {g.section ? <button className="tree-head" disabled={!enabled} aria-current={here.page === "courses" && g.name !== "Notes" && g.section === section ? "page" : undefined} onClick={() => (course ? openSection(course, g.section!) : g.page?.())}><span>{g.name}</span>{!!g.count && <small>{g.count}</small>}</button> : <h3>{g.name}</h3>}
        {list(g.name, g.items)}
      </div>)}
      {course && !things.sources.length && !things.sets.length && <button className="tree-more" disabled={!enabled} onClick={addReading}>Add a reading</button>}
    </section>}
    {folders && <section aria-label="Folders">
      <header><h2>Folders</h2><button className="strip-button" aria-label="Create folder" disabled={!enabled} onClick={newFolder}><Plus size={14} aria-hidden /></button></header>
      <ul role="list">{w.folders.filter((f) => !f.archived).map((f) => <li key={f.id} className="tree-row folder-row" {...dropTarget("folder:" + f.id, "set")}>
        <button className="tree-item" onClick={() => openFolder(f.id)} {...menu.keys(f.title, () => folderItems(f))}><FolderClosed size={14} aria-hidden /><span>{f.title}</span></button>{menu.trigger(f.title, () => folderItems(f))}</li>)}</ul>
    </section>}
    <section aria-label="Your boards">
      <header><h2>Boards</h2><button className="strip-button" aria-label="New board" disabled={!enabled} onClick={addBoard}><Plus size={14} aria-hidden /></button></header>
      {boards.length ? list("Boards ", boards.map(boardItem)) : <p>A board holds a reading and what you think about it.</p>}
    </section>
  </aside>;
}
