import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A table that may scroll sideways on a narrow screen. It is a named, focusable region so the
 * keyboard can scroll it, and it says "Scroll sideways" (visibly) only while content overflows.
 */
export function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOver(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const table = el.firstElementChild;
    if (table) ro.observe(table);
    return () => ro.disconnect();
  }, []);
  return (
    <>
      <div className="quiz-table-wrap guide-scroll" role="region" aria-label={label} tabIndex={0} ref={ref}>
        {children}
      </div>
      {over && (
        <p className="guide-scroll-hint muted small" aria-hidden="true">
          Scroll sideways to see every column.
        </p>
      )}
    </>
  );
}
