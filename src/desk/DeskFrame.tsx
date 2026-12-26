import { useEffect, type ReactNode, type RefObject } from "react";
import type { ChoiceFormat } from "../assessment";
import type { Course } from "../model";

export type DeskCourseProps = {
  course: Course;
  courses: Course[];
  chooseCourse: (id: string) => void;
  saveState: string;
};

type FrameProps = DeskCourseProps & {
  section: string; spot?: string; drilling: boolean; wide: boolean;
  shelfOpen: boolean; setShelfOpen: (open: boolean) => void; sheetOpen: boolean;
  shelf: ReactNode; children: ReactNode; embedded?: boolean;
};

export function DeskFrame({ course, courses, chooseCourse, saveState, section, spot, drilling, wide,
  shelfOpen, setShelfOpen, sheetOpen, shelf, children, embedded }: FrameProps) {
  return (
    <div className={`desk${embedded ? " embedded" : ""}${drilling ? " drilling" : ""}${wide ? " wide-drill" : ""}${shelfOpen ? " shelf-open" : ""}${sheetOpen ? " sheet-open" : ""}`}>
      {embedded && <header className="desk-top desk-top-embedded">
        <button className="desk-shelf-toggle quiet" disabled={drilling} aria-expanded={shelfOpen} onClick={() => setShelfOpen(!shelfOpen)}>Contents</button>
        {spot && <b>{spot}</b>}
      </header>}
      {!embedded && <header className="desk-top">
        <button className="desk-shelf-toggle quiet" disabled={drilling} aria-expanded={shelfOpen} onClick={() => setShelfOpen(!shelfOpen)}>Course</button>
        <span className="desk-mark">Lumen<span>.</span></span>
        <nav className="desk-crumb" aria-label="You are here">
          <span>{course.title}</span><span aria-hidden="true">›</span><span>{section}</span>
          {spot && <><span aria-hidden="true">›</span><b>{spot}</b></>}
        </nav>
        <span className="desk-save" role="status">{saveState}</span>
        <a href={location.pathname}>Open Lumen</a>
      </header>}

      <aside className="desk-shelf" inert={drilling} aria-label="Course contents">
        {!embedded && <label className="desk-course-pick">
          <span className="sr-only">Course</span>
          <select value={course.id} onChange={e => chooseCourse(e.target.value)}>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>}
        {shelf}
      </aside>
      {children}
    </div>
  );
}

export function useCategoryEdgeScroll(panelRef: RefObject<HTMLElement | null>, format?: ChoiceFormat) {
  // CategorySort tracks the token and destination. Its host scrolls the panel during an edge drag.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || format !== "category-sort") return;
    let frame = 0;
    let pointerY = 0;
    const scroll = () => {
      frame = 0;
      if (!panel.querySelector(".category-preview")) return;
      const bounds = panel.getBoundingClientRect();
      const dy = pointerY < bounds.top + 80 ? -12 : pointerY > bounds.bottom - 80 ? 12 : 0;
      if (dy) {
        panel.scrollTop += dy;
        frame = requestAnimationFrame(scroll);
      }
    };
    const move = (event: PointerEvent) => {
      if (!event.isPrimary || event.buttons !== 1 || !(event.target as Element).closest(".category-token")) return;
      pointerY = event.clientY;
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    panel.addEventListener("pointermove", move);
    return () => { panel.removeEventListener("pointermove", move); cancelAnimationFrame(frame); };
  }, [panelRef, format]);
}
