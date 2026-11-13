import { useEffect, useState, type RefObject } from "react";

export interface SelectionAction {
  label: string;
  primary?: boolean;
  run: (passage: string) => void;
}

// A small toolbar that floats above text selected inside `container`.
// Each action receives the selected passage; the buttons keep the selection
// alive, so the existing passage actions below the reader still work too.
export default function SelectionToolbar({
  container,
  actions,
}: {
  container: RefObject<HTMLElement | null>;
  actions: SelectionAction[];
}) {
  const [at, setAt] = useState<{ x: number; y: number; text: string } | null>(null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      const selection = window.getSelection();
      const box = container.current;
      const text = selection?.toString() ?? "";
      if (
        !selection ||
        !box ||
        selection.isCollapsed ||
        !text.trim() ||
        !selection.rangeCount ||
        !box.contains(selection.anchorNode) ||
        !box.contains(selection.focusNode)
      )
        return setAt(null);
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      if (!rect.width && !rect.height) return setAt(null);
      setAt({
        x: Math.min(Math.max(rect.left + rect.width / 2, 150), window.innerWidth - 150),
        // Below the selection when there is no room above it.
        y: rect.top > 56 ? rect.top - 8 : rect.bottom + 44,
        text,
      });
    };
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    document.addEventListener("selectionchange", queue);
    window.addEventListener("scroll", queue, true);
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", queue);
      window.removeEventListener("scroll", queue, true);
      window.removeEventListener("resize", queue);
    };
  }, [container]);
  if (!at || !actions.length) return null;
  return (
    <div
      className="selection-toolbar"
      role="toolbar"
      aria-label="Selection actions"
      style={{ left: at.x, top: at.y }}
    >
      {actions.map((a) => (
        <button
          key={a.label}
          className={a.primary ? "primary" : ""}
          // Keep the text selected while the button takes the click.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            a.run(at.text);
            setAt(null);
          }}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}
