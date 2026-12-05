import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Ellipsis } from "lucide-react";
import { alphabeticalCourses, courseTone } from "./course-workspace";
import type { Course } from "./model";
import { dropTarget } from "./organize";
import { courseTab, courseTabsFor } from "./course-tabs";

type Menu = { course: Course; x: number; y: number; returnTo: HTMLElement };


export function CourseRail({
  courses,
  selected,
  activeTab,
  guided,
  pins,
  expanded,
  disabled,
  listActive,
  openList,
  open,
  toggle,
  openTab,
  readings,
  todayReadings,
  pin,
  rename,
  remove,
  peek,
}: {
  peek?: (course: Course) => string;
  courses: Course[];
  selected?: string;
  activeTab?: string;
  // Courses that have a study guide; their first section is Guide.
  guided?: Set<string>;
  pins: string[];
  expanded: string[];
  disabled: boolean;
  listActive: boolean;
  openList: () => void;
  open: (course: Course) => void;
  toggle: (course: Course) => void;
  openTab: (course: Course, tab: string) => void;
  readings: (course: Course) => void;
  todayReadings: (course: Course) => void;
  pin: (course: Course) => void;
  rename: (course: Course) => void;
  remove: (course: Course) => void;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const ordered = alphabeticalCourses(courses);
  const pinned = ordered.filter((c) => pins.includes(c.id));
  const own = ordered.filter((c) => !c.demo && !pins.includes(c.id));
  const samples = ordered.filter((c) => c.demo && !pins.includes(c.id));

  useEffect(() => {
    if (!menu) return;
    popup.current?.querySelector("button")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!popup.current?.contains(event.target as Node)) setMenu(null);
    };
    const resize = () => setMenu(null);
    document.addEventListener("pointerdown", dismiss);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("resize", resize);
    };
  }, [menu]);

  function show(
    course: Course,
    event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>,
  ) {
    if (disabled) return;
    event.preventDefault();
    const returnTo = event.currentTarget;
    const rect = returnTo.getBoundingClientRect();
    const pointer =
      "clientX" in event &&
      event.type === "contextmenu" &&
      (event.clientX || event.clientY);
    setMenu({
      course,
      returnTo,
      x: pointer ? event.clientX : rect.left,
      y: pointer ? event.clientY : rect.bottom,
    });
  }

  function row(course: Course) {
    const isOpen = expanded.includes(course.id);
    return (
      <div className="course-rail-item" key={course.id}>
      <div className={"course-rail-row" + (isOpen ? " expanded" : "")} {...dropTarget("course:" + course.id, "note")}>
        <button
          className="quiet icon course-caret"
          aria-label={`${isOpen ? "Collapse" : "Expand"} ${course.title}`}
          aria-expanded={isOpen}
          disabled={disabled}
          onClick={() => toggle(course)}
        >
          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <button
          className={
            selected === course.id
              ? "course-rail-link active"
              : "course-rail-link"
          }
          disabled={disabled}
          aria-current={selected === course.id && (!isOpen || !activeTab) ? "page" : undefined}
          data-tip={peek?.(course) ?? course.title}
          onClick={() => open(course)}
          onContextMenu={(event) => show(course, event)}
          onKeyDown={(event) => {
            if (
              event.key === "ContextMenu" ||
              (event.shiftKey && event.key === "F10")
            )
              show(course, event);
          }}
        >
          <span
            data-tone={courseTone(course.id)}
            className="course-initial"
            aria-hidden="true"
          >
            {course.title.slice(0, 1)}
          </span>
          <span className="course-rail-title">{course.title}</span>
        </button>
        <button
          className="quiet icon course-options-trigger"
          aria-label={`Options for ${course.title}`}
          aria-haspopup="menu"
          aria-expanded={menu?.course.id === course.id}
          disabled={disabled}
          onClick={(event) => show(course, event)}
        >
          <Ellipsis size={17} />
        </button>
      </div>
      {isOpen && (
        <div className="course-sections" role="group" aria-label={`${course.title} sections`}>
          {courseTabsFor(!!guided?.has(course.id)).map((tab) => {
            const current = selected === course.id && !!activeTab && courseTab(activeTab, !!guided?.has(course.id)) === tab;
            return (
              <button
                key={tab}
                data-warm-page="courses"
                data-warm-course={course.id}
                className={current ? "active" : ""}
                aria-current={current ? "page" : undefined}
                disabled={disabled}
                onClick={() => openTab(course, tab)}
              >
                {tab}
              </button>
            );
          })}
        </div>
      )}
      </div>
    );
  }

  return (
    <section className="course-rail" aria-label="Your courses">
      <div className="course-rail-head">
        <span className="sidebar-caption">Your courses</span>
        <button
          className={"quiet small" + (listActive ? " active" : "")}
          data-warm-page="courses"
          aria-current={listActive ? "page" : undefined}
          disabled={disabled}
          onClick={openList}
        >
          All courses
        </button>
      </div>
      {pinned.length > 0 && (
        <div className="course-rail-group" aria-label="Pinned courses">
          <small>Pinned</small>
          {pinned.map(row)}
        </div>
      )}
      {own.map(row)}
      {samples.length > 0 && (
        <details
          className="course-rail-group"
          open={
            (!own.length && !pinned.length) ||
            samples.some((c) => c.id === selected)
          }
        >
          <summary>Sample courses</summary>
          {samples.map(row)}
        </details>
      )}
      {menu &&
        !disabled &&
        createPortal(
          <div
            className="course-context-menu"
            role="menu"
            aria-label={`Options for ${menu.course.title}`}
            ref={popup}
            style={{
              left: Math.max(8, Math.min(menu.x, window.innerWidth - 198)),
              top: Math.max(8, Math.min(menu.y, window.innerHeight - 210)),
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" || event.key === "Tab") {
                if (event.key === "Escape") event.preventDefault();
                setMenu(null);
                menu.returnTo.focus();
              } else if (
                ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
              ) {
                event.preventDefault();
                const items = Array.from(
                  popup.current?.querySelectorAll("button") ?? [],
                );
                const index = items.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          items.length) %
                        items.length;
                items[next]?.focus();
              }
            }}
          >
            {(
              [
                ["Open readings", readings],
                ["Today’s readings", todayReadings],
                [
                  pins.includes(menu.course.id) ? "Unpin course" : "Pin course",
                  pin,
                ],
                ["Rename course", rename],
                ["Delete course", remove],
              ] as const
            ).map(([label, action]) => (
              <button
                role="menuitem"
                key={label}
                type="button"
                onClick={() => {
                  setMenu(null);
                  menu.returnTo.focus();
                  action(menu.course);
                }}
              >
                {label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </section>
  );
}
