// The row of open tabs. Sizes follow Onlook's tab strip: 36 high, 200 wide shrinking to 128, and a name that fades out.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { BookOpenText, ChartColumn, FileText, GraduationCap, Layers, LayoutDashboard, LibraryBig, ListChecks, NotebookText, Plus, Settings, Shapes, Sparkles, StickyNote, Sun, Trash2, X, type LucideIcon } from "lucide-react";
import type { Page, Workspace } from "../model";
import type { MenuItem, useContextMenu } from "../organize";
import type { CourseIndex } from "../course-index";
import { courseOf, kindOf, nameOf, pathTo, type Kind } from "./places";
import { TODAY, type Tab, type Tabs } from "./tabs";

export const kindIcon: Record<Kind, LucideIcon> = { today: Sun, reading: BookOpenText, note: StickyNote, file: FileText, board: LayoutDashboard, cards: Layers, quiz: ListChecks, guide: NotebookText, course: GraduationCap, lesson: BookOpenText, page: Shapes };
export const kindName: Record<Kind, string> = { today: "", reading: "Reading", note: "Note", file: "Study file", board: "Board", cards: "Cards", quiz: "Questions", guide: "Study guide", course: "Course", lesson: "Lesson", page: "" };
const pageIcon: Partial<Record<Page, LucideIcon>> = { courses: GraduationCap, board: LayoutDashboard, sets: Layers, decks: Layers, set: Layers, quiz: Layers, sources: LibraryBig, questions: LibraryBig, guides: LibraryBig, reader: LibraryBig, stats: ChartColumn, settings: Settings, trash: Trash2, ai: Sparkles };
/** Practice that was begun and not finished waits in its tab. */
const waiting = (w: Workspace, t: Tab) => t.at.page === "study" ? w.sessions.some((s) => s.id === t.at.sessionId && !s.done && s.questions.length)
  : t.key.startsWith("quiz:") && !!w.assessmentRuns?.some((r) => r.id === t.at.quizRunId && r.submitted === undefined);

export function TabStrip({ w, index, tabs, enabled, menu, pick, shut, shutOthers, shift, add }: {
  w: Workspace; index: CourseIndex; tabs: Tabs; enabled: boolean; menu: ReturnType<typeof useContextMenu>;
  pick: (key: string) => void; shut: (key: string) => void; shutOthers: (key: string) => void; shift: (key: string, to: number) => void; add: () => void;
}) {
  const row = useRef<HTMLUListElement>(null), drag = useRef<{ key: string; x: number; moved: boolean }>(undefined), [held, setHeld] = useState<{ key: string; dx: number }>();
  useEffect(() => { row.current?.querySelector("[data-open]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [tabs]);
  const at = (key: string) => tabs.list.findIndex((x) => x.key === key);
  const items = (t: Tab): MenuItem[] => [
    ...(t.key === TODAY ? [] : [{ label: "Close", action: () => shut(t.key) }]),
    ...(tabs.list.some((x) => x.key !== TODAY && x.key !== t.key) ? [{ label: t.key === TODAY ? "Close the rest" : "Close the others", action: () => shutOthers(t.key) }] : []),
    ...(at(t.key) > 1 ? [{ label: "Move left", action: () => shift(t.key, at(t.key) - 1) }] : []),
    ...(t.key !== TODAY && at(t.key) < tabs.list.length - 1 ? [{ label: "Move right", action: () => shift(t.key, at(t.key) + 1) }] : []),
  ];
  // A dragged tab follows the pointer and changes places once it is past the middle of the next one.
  const slide = (e: PointerEvent<HTMLLIElement>) => {
    const d = drag.current;
    if (!d || !e.buttons) return;
    let dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 6) return;
    if (!d.moved) { d.moved = true; e.currentTarget.setPointerCapture(e.pointerId); }
    const side = Math.sign(dx), next = (side < 0 ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling) as HTMLElement | null, i = at(d.key);
    if (next && (side > 0 ? i < tabs.list.length - 1 : i > 1) && Math.abs(dx) > next.offsetWidth / 2) { shift(d.key, i + side); d.x += side * next.offsetWidth; dx = e.clientX - d.x; }
    setHeld({ key: d.key, dx });
  };
  const letGo = () => { setHeld(undefined); setTimeout(() => { drag.current = undefined; }); };
  // A course, its reading and its cards are often called the same. Then each tab says which one it is, and two of the same kind say where they belong.
  const names = tabs.list.map((t) => nameOf(w, t.at)), kinds = tabs.list.map((t) => kindName[kindOf(t.at)]);
  const words = tabs.list.map((t, i) => {
    const same = names.flatMap((n, j) => (j !== i && n.toLowerCase() === names[i].toLowerCase() ? [j] : []));
    if (!same.length || !kinds[i]) return "";
    return (same.some((j) => kinds[j] === kinds[i]) && courseOf(w, index, t.at)?.title) || kinds[i];
  });
  return <nav className="open-tabs" aria-label="Open tabs">
    <ul ref={row} role="list" onKeyDown={(e) => {
      const to = { ArrowLeft: -1, ArrowRight: 1 }[e.key], all = [...row.current!.querySelectorAll<HTMLButtonElement>(".tab-name")], i = all.indexOf(e.target as HTMLButtonElement);
      if (i < 0) return;
      if (to || e.key === "Home" || e.key === "End") { e.preventDefault(); all[e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (i + to! + all.length) % all.length].focus(); }
      else if ((e.key === "Delete" || e.key === "Backspace") && tabs.list[i].key !== TODAY && enabled) { e.preventDefault(); shut(tabs.list[i].key); requestAnimationFrame(() => row.current?.querySelector<HTMLElement>("[data-open] .tab-name")?.focus()); }
    }}>
      {tabs.list.map((t, i) => {
        const kind = kindOf(t.at), name = names[i], says = words[i], open = t.key === tabs.open, Icon = (kind === "page" && pageIcon[t.at.page as Page]) || kindIcon[kind], under = pathTo(w, courseOf(w, index, t.at), t.at).slice(0, -1).map((s) => s.label).join(" › "), waits = waiting(w, t);
        return <li key={t.key} className="tab" data-open={open || undefined} data-kind={kind} data-held={held?.key === t.key || undefined} style={held?.key === t.key ? { translate: `${held.dx}px` } : undefined}
          onPointerDown={(e) => { if (e.button === 0 && t.key !== TODAY && enabled && e.pointerType === "mouse") drag.current = { key: t.key, x: e.clientX, moved: false }; }} onPointerMove={slide} onPointerUp={letGo} onPointerCancel={letGo}
          onAuxClick={(e) => { if (e.button === 1 && enabled) shut(t.key); }}>
          <button className="tab-name" aria-current={open ? "page" : undefined} disabled={!enabled && !open} data-tip={t.key === TODAY || held ? undefined : name + (under ? "\n" + under : "")}
            onClick={() => { if (!drag.current?.moved && !open) pick(t.key); }} {...menu.keys(name, () => items(t))}>
            <Icon size={14} aria-hidden />{says && <span className="tab-kind" aria-hidden>{says}</span>}<span className="tab-label">{name}</span>{kindName[kind] && <span className="sr-only">, {kindName[kind].toLowerCase()}</span>}{waits && <i className="tab-waits"><span className="sr-only">, not finished</span></i>}
          </button>
          {t.key !== TODAY && <button className="tab-close" aria-label={"Close " + name + (says ? ", " + says.toLowerCase() : "")} tabIndex={open ? 0 : -1} disabled={!enabled} onClick={() => shut(t.key)}><X size={14} aria-hidden /></button>}
        </li>;
      })}
    </ul>
    <button className="strip-button" aria-label="Open something else" data-keys="⌘K" disabled={!enabled} onClick={add}><Plus size={16} aria-hidden /></button>
  </nav>;
}
/** What sits at the two ends of the strip. */
export const StripEnd = ({ side, children }: { side: "left" | "right"; children: ReactNode }) => <div className="strip-end" data-side={side}>{children}</div>;
