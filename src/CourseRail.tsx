import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { Ellipsis } from "lucide-react";
import { courseTone } from "./course-workspace";
import type { Course } from "./model";

type Menu = { course: Course; x: number; y: number; returnTo: HTMLElement };

export function CourseRail({
  courses,
  selected,
  pins,
  recent,
  disabled,
  open,
  readings,
  todayReadings,
  pin,
  rename,
  remove,
}: {
  courses: Course[];
  selected?: string;
  pins: string[];
  recent: string[];
  disabled: boolean;
  open: (course: Course) => void;
  readings: (course: Course) => void;
  todayReadings: (course: Course) => void;
  pin: (course: Course) => void;
  rename: (course: Course) => void;
  remove: (course: Course) => void;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const ordered = [...courses].sort((a, b) => {
    const rank = (c: Course) =>
      recent.includes(c.id) ? recent.indexOf(c.id) : Infinity;
    return rank(a) - rank(b) || a.title.localeCompare(b.title);
  });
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
    return (
      <div className="course-rail-row" key={course.id}>
        <button
          className={
            selected === course.id
              ? "course-rail-link active"
              : "course-rail-link"
          }
          disabled={disabled}
          title={course.title}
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
          <span>{course.title}</span>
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
    );
  }

  return (
    <section className="course-rail" aria-label="Your courses">
      <span className="sidebar-caption">YOUR COURSES</span>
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
