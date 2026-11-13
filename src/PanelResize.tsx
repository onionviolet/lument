import { useRef, useState } from "react";

export function usePanelWidth(
  key: string,
  fallback: number,
  min: number,
  max: number,
) {
  const [width, setWidth] = useState(() => {
    const stored =
      typeof localStorage === "undefined"
        ? 0
        : Number(localStorage.getItem(key));
    return stored >= min && stored <= max ? stored : fallback;
  });
  return {
    width,
    fallback,
    min,
    max,
    resize(value: number, persist: boolean) {
      const next = Math.min(max, Math.max(min, Math.round(value)));
      setWidth(next);
      if (persist) localStorage.setItem(key, String(next));
    },
  };
}

export function PanelResize({
  panel,
  label,
  controls,
  side,
  className,
}: {
  panel: ReturnType<typeof usePanelWidth>;
  label: string;
  controls: string;
  side: "left" | "right";
  className: string;
}) {
  const drag = useRef<{ start: number; width: number; latest: number } | null>(
    null,
  );
  const direction = side === "left" ? 1 : -1;
  return (
    <div
      className={`panel-resize ${className}`}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={panel.width}
      aria-valuemin={panel.min}
      aria-valuemax={panel.max}
      data-tip="Drag or use the arrow keys to resize. Double-click to reset."
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.focus();
        drag.current = {
          start: event.clientX,
          width: panel.width,
          latest: panel.width,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const active = drag.current;
        if (!active || !event.currentTarget.hasPointerCapture(event.pointerId))
          return;
        active.latest =
          active.width + (event.clientX - active.start) * direction;
        panel.resize(active.latest, false);
      }}
      onLostPointerCapture={() => {
        if (drag.current) panel.resize(drag.current.latest, true);
        drag.current = null;
      }}
      onDoubleClick={() => panel.resize(panel.fallback, true)}
      onKeyDown={(event) => {
        const key = event.key;
        if (!["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(key))
          return;
        event.preventDefault();
        if (key === "Home") panel.resize(panel.min, true);
        else if (key === "End") panel.resize(panel.max, true);
        else if (key === "Enter") panel.resize(panel.fallback, true);
        else
          panel.resize(
            panel.width + (key === "ArrowRight" ? 1 : -1) * direction * 16,
            true,
          );
      }}
    />
  );
}
