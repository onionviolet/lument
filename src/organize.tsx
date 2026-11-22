// Shared organizing controls for library lists: a context menu (right-click, the
// options button, Shift+F10 or the ContextMenu key), pointer drag onto labeled drop
// targets, collapsible group sections, and per-device list preferences.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Ellipsis } from "lucide-react";

// ---- Context menu ----

export type MenuItem =
  | { label: string; action: () => void; danger?: boolean; disabled?: boolean; hint?: string }
  | { heading: string };

type OpenMenu = { label: string; items: MenuItem[]; x: number; y: number; returnTo: HTMLElement };

export function useContextMenu() {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  function show(
    event: ReactMouseEvent<HTMLElement> | ReactKeyboardEvent<HTMLElement>,
    label: string,
    items: MenuItem[],
  ) {
    event.preventDefault();
    event.stopPropagation();
    const returnTo = event.currentTarget;
    const rect = returnTo.getBoundingClientRect();
    const pointer = "clientX" in event && event.type === "contextmenu" && (event.clientX || event.clientY);
    setMenu({
      label,
      items,
      returnTo,
      x: pointer ? event.clientX : rect.left,
      y: pointer ? event.clientY : rect.bottom,
    });
  }
  // Keyboard users open the same menu with Shift+F10 or the ContextMenu key.
  const keys = (label: string, items: () => MenuItem[]) => ({
    onContextMenu: (event: ReactMouseEvent<HTMLElement>) => show(event, label, items()),
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) show(event, label, items());
    },
  });
  const trigger = (label: string, items: () => MenuItem[]) => (
    <button
      type="button"
      className="quiet icon options-trigger"
      aria-label={`Options for ${label}`}
      aria-haspopup="menu"
      aria-expanded={menu?.label === label}
      onClick={(event) => show(event, label, items())}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <Ellipsis size={17} />
    </button>
  );
  const element = menu && <ContextMenu menu={menu} close={() => setMenu(null)} />;
  return { show, keys, trigger, element };
}

function ContextMenu({ menu, close }: { menu: OpenMenu; close: () => void }) {
  const popup = useRef<HTMLDivElement>(null);
  useEffect(() => {
    popup.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!popup.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", dismiss);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("resize", close);
    };
  }, [menu]);
  const height = Math.min(window.innerHeight - 16, 36 * menu.items.length + 12);
  return createPortal(
    <div
      className="course-context-menu library-menu"
      role="menu"
      aria-label={`Options for ${menu.label}`}
      ref={popup}
      style={{
        left: Math.max(8, Math.min(menu.x, window.innerWidth - 238)),
        top: Math.max(8, Math.min(menu.y, window.innerHeight - height - 8)),
        maxHeight: window.innerHeight - 16,
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") event.preventDefault();
          close();
          menu.returnTo.focus();
        } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const items = Array.from(popup.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? items.length - 1
                : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          items[next]?.focus();
        }
      }}
    >
      {menu.items.map((item, index) =>
        "heading" in item ? (
          <span className="library-menu-heading" role="presentation" key={index}>
            {item.heading}
          </span>
        ) : (
          <button
            role="menuitem"
            type="button"
            key={index}
            disabled={item.disabled}
            data-tip={item.hint}
            className={item.danger ? "library-menu-danger" : undefined}
            onClick={() => {
              close();
              menu.returnTo.focus();
              item.action();
            }}
          >
            {item.label}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

// ---- Drag to move ----
// Pointer-based, like category sorting, because it is proven in the desktop WebView and
// also works with touch. Drop targets carry data-drop-target="<target>" and
// data-drop-accepts="set note". A drag starts after 6 px, so a click still opens.

export function useDragToMove(kind: "set" | "note", enabled: boolean, drop: (id: string, target: string) => void) {
  const gesture = useRef<{ id: string; label: string; pointer: number; x: number; y: number; moved: boolean; element: HTMLElement } | null>(null);
  const suppressClick = useRef(false);
  const over = useRef<HTMLElement | null>(null);
  const [preview, setPreview] = useState<{ label: string; x: number; y: number } | null>(null);

  const pointer = useRef({ x: 0, y: 0 });
  const frame = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The target under the pointer. Targets with data-drop-sides ("x" or "y") also
  // report which half the pointer is in, for placing an item before or after them.
  const targetAt = (x: number, y: number) => {
    const element = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-drop-target]");
    if (!element || !(element.dataset.dropAccepts ?? "").split(" ").includes(kind)) return null;
    const sides = element.dataset.dropSides;
    if (!sides) return { element, target: element.dataset.dropTarget!, side: "" };
    const r = element.getBoundingClientRect();
    const side = (sides === "x" ? x < r.left + r.width / 2 : y < r.top + r.height / 2) ? "before" : "after";
    return { element, target: `${element.dataset.dropTarget}:${side}`, side };
  };
  const highlight = (found: { element: HTMLElement; side: string } | null) => {
    const element = found?.element ?? null;
    if (over.current !== element) over.current?.removeAttribute("data-drop-over");
    element?.setAttribute("data-drop-over", found!.side);
    over.current = element;
  };
  // Near the edge of a scrolling list or the window, keep scrolling while dragging so
  // targets further away (a folder low in the sidebar) can be reached.
  const autoScroll = () => {
    const { x, y } = pointer.current;
    const edge = 48;
    const step = (gap: number) => Math.ceil(Math.min(edge, gap) / 4);
    let scrolled = false;
    for (let el = document.elementFromPoint(x, y) as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
      if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY) || el.scrollHeight <= el.clientHeight) continue;
      const r = el.getBoundingClientRect();
      const dy = y < r.top + edge ? -step(r.top + edge - y) : y > r.bottom - edge ? step(y - (r.bottom - edge)) : 0;
      const before = el.scrollTop;
      if (dy) el.scrollTop += dy;
      if (el.scrollTop !== before) {
        scrolled = true;
        break;
      }
    }
    if (!scrolled) {
      const h = window.innerHeight;
      const dy = y < edge ? -step(edge - y) : y > h - edge ? step(y - (h - edge)) : 0;
      if (dy) window.scrollBy(0, dy);
    }
    if (gesture.current?.moved) {
      highlight(targetAt(x, y));
      frame.current = setTimeout(autoScroll, 16);
    }
  };
  const end = () => {
    clearTimeout(frame.current);
    const g = gesture.current;
    if (g?.moved && g.element.hasPointerCapture(g.pointer)) g.element.releasePointerCapture(g.pointer);
    gesture.current = null;
    highlight(null);
    setPreview(null);
  };
  useEffect(() => {
    if (!preview) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Swallow the click that the release will produce, then nothing after it.
        suppressClick.current = true;
        window.addEventListener("pointerup", () => setTimeout(() => (suppressClick.current = false), 0), { once: true });
        end();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [!!preview]);

  return {
    preview:
      preview &&
      createPortal(
        <div className="drag-preview" style={{ left: preview.x, top: preview.y }} aria-hidden>
          {preview.label}
        </div>,
        document.body,
      ),
    handlers: (id: string, label: string) => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        suppressClick.current = false;
        if (!enabled || event.button !== 0 || !event.isPrimary || gesture.current) return;
        // Controls inside the card keep their own clicks.
        if ((event.target as Element).closest("input, select, textarea, a, button:not([data-drag-handle])")) return;
        gesture.current = { id, label, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false, element: event.currentTarget };
      },
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
        const g = gesture.current;
        if (!g || g.pointer !== event.pointerId) return;
        if (!g.moved) {
          if (Math.hypot(event.clientX - g.x, event.clientY - g.y) <= 6) return;
          g.moved = true;
          // A timer, not animation frames, so scrolling continues in a background window too.
          frame.current = setTimeout(autoScroll, 16);
          // Capture only once dragging, so an ordinary click still reaches its button.
          try {
            g.element.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic or already-ended pointers cannot be captured; moves still arrive here.
          }
        }
        pointer.current = { x: event.clientX, y: event.clientY };
        setPreview({
          label: g.label,
          x: Math.min(event.clientX + 14, window.innerWidth - 220),
          y: Math.min(event.clientY + 14, window.innerHeight - 50),
        });
        highlight(targetAt(event.clientX, event.clientY));
      },
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
        const g = gesture.current;
        if (!g || g.pointer !== event.pointerId) return;
        const target = g.moved ? targetAt(event.clientX, event.clientY)?.target : undefined;
        if (g.moved) {
          // Swallow only the click this release produces, never a later one.
          suppressClick.current = true;
          setTimeout(() => (suppressClick.current = false), 0);
        }
        end();
        if (target) drop(g.id, target);
      },
      onPointerCancel: () => end(),
      onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>) => {
        if (gesture.current?.pointer === event.pointerId) end();
      },
      // A completed drag must not also open the card.
      onClickCapture: (event: ReactMouseEvent<HTMLElement>) => {
        if (suppressClick.current) {
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      },
    }),
  };
}

export const dropTarget = (target: string, accepts: string, sides?: "x" | "y") => ({
  "data-drop-target": target,
  "data-drop-accepts": accepts,
  ...(sides ? { "data-drop-sides": sides } : {}),
});

// ---- Selection ----
// Cmd or Ctrl click toggles an item, Shift click selects a range in list order, and
// Escape clears. Actions on a selected item apply to the whole selection.

export function useSelection(order: string[]) {
  const [picked, setPicked] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const ids = picked.filter((id) => order.includes(id));
  const toggle = (id: string) => {
    anchor.current = id;
    setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  };
  // True when the click changed the selection instead of opening the item.
  const click = (event: ReactMouseEvent, id: string) => {
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      toggle(id);
      return true;
    }
    if (event.shiftKey) {
      event.preventDefault();
      const from = order.indexOf(anchor.current && order.includes(anchor.current) ? anchor.current : id);
      const to = order.indexOf(id);
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      setPicked((current) => [...new Set([...current.filter((x) => order.includes(x)), ...range])]);
      anchor.current ??= id;
      return true;
    }
    return false;
  };
  const clear = () => {
    anchor.current = null;
    setPicked([]);
  };
  useEffect(() => {
    if (!ids.length) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector('[role="dialog"], [role="menu"]')) clear();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [ids.length]);
  return {
    ids,
    has: (id: string) => ids.includes(id),
    // The items an action on `id` applies to: the selection when it includes `id`.
    targets: (id: string) => (ids.includes(id) && ids.length > 1 ? ids : [id]),
    toggle,
    click,
    clear,
  };
}

export function SelectionBar({ count, noun, clear, children }: { count: number; noun: string; clear: () => void; children: ReactNode }) {
  if (count < 1) return null;
  return (
    <div className="selection-bar" role="toolbar" aria-label={`Selected ${noun}`}>
      <strong aria-live="polite">
        {count} {count === 1 ? noun.replace(/s$/, "") : noun} selected
      </strong>
      {children}
      <button type="button" className="quiet" onClick={clear}>
        Clear
      </button>
    </div>
  );
}

// ---- Group sections ----

export function GroupSection({
  id,
  title,
  count,
  collapsed,
  toggle,
  drop,
  children,
}: {
  id: string;
  title: string;
  count: number;
  collapsed: boolean;
  toggle: () => void;
  drop?: { target: string; accepts: string };
  children: ReactNode;
}) {
  const body = `library-group-${id.replace(/[^\w-]/g, "_")}`;
  return (
    <section className="library-group" aria-labelledby={`${body}-heading`}>
      <h3 className="library-group-heading" id={`${body}-heading`} {...(drop ? dropTarget(drop.target, drop.accepts) : {})}>
        <button type="button" aria-expanded={!collapsed} aria-controls={body} onClick={toggle}>
          <ChevronRight size={16} aria-hidden className="library-group-chevron" />
          <span>{title}</span>
          <span className="library-group-count">{count}</span>
        </button>
      </h3>
      <div id={body} hidden={collapsed}>
        {children}
      </div>
    </section>
  );
}

// ---- Per-device list preferences ----

export type ListPrefs = { groupBy: string; density: "cards" | "rows"; collapsed: string[] };
const prefsKey = "lumen.library-lists.v1";

export function readListPrefs(list: "sets" | "notes", defaults: ListPrefs): ListPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(prefsKey) || "{}")[list] ?? {};
    return {
      groupBy: typeof saved.groupBy === "string" ? saved.groupBy : defaults.groupBy,
      density: saved.density === "rows" || saved.density === "cards" ? saved.density : defaults.density,
      collapsed: Array.isArray(saved.collapsed) ? saved.collapsed.filter((x: unknown) => typeof x === "string") : defaults.collapsed,
    };
  } catch {
    return defaults;
  }
}

export function useListPrefs(list: "sets" | "notes", defaults: ListPrefs) {
  const [prefs, setPrefs] = useState(() => readListPrefs(list, defaults));
  const change = (patch: Partial<ListPrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      try {
        const all = JSON.parse(localStorage.getItem(prefsKey) || "{}");
        localStorage.setItem(prefsKey, JSON.stringify({ ...all, [list]: next }));
      } catch {
        // List layout is a convenience; it works without storage.
      }
      return next;
    });
  };
  const toggleGroup = (key: string) =>
    change({
      collapsed: prefs.collapsed.includes(key)
        ? prefs.collapsed.filter((k) => k !== key)
        : [...prefs.collapsed, key],
    });
  return { prefs, change, toggleGroup };
}

// Date buckets shared by sets and notes.
export function dateGroup(time: number, now = Date.now()) {
  const day = 86400000;
  const age = now - time;
  if (age < 7 * day) return "This week";
  if (age < 31 * day) return "This month";
  return "Earlier";
}
export const dateGroupOrder = ["This week", "This month", "Earlier"];
