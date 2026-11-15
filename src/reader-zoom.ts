import { useEffect, useRef, type RefObject } from "react";

export type ZoomStep = 1 | -1 | 0;

// The key part is separate so it can be tested without a browser.
export function zoomKey(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}): ZoomStep | undefined {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return undefined;
  if (event.key === "=" || event.key === "+") return 1;
  if (event.key === "-" || event.key === "_") return -1;
  if (event.key === "0") return 0;
  return undefined;
}

export function nextZoom(levels: number[], current: number, step: ZoomStep, reset: number) {
  if (step === 0) return reset;
  return step > 0
    ? (levels.find((level) => level > current + 0.001) ?? levels.at(-1)!)
    : (levels.filter((level) => level < current - 0.001).at(-1) ?? levels[0]);
}

/**
 * One zoom behaviour for every reader: Cmd or Ctrl with plus, minus and zero
 * while the reader is open, and a trackpad pinch over the reading surface.
 * Each reader decides what a step means (font size, image width, PDF scale).
 */
export function useReaderZoom(
  surface: RefObject<HTMLElement | null>,
  step: (direction: ZoomStep) => void,
  { enabled = true, pinch = true }: { enabled?: boolean; pinch?: boolean } = {},
) {
  const latest = useRef(step);
  latest.current = step;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener(
      "keydown",
      (event) => {
        const direction = zoomKey(event);
        if (direction === undefined) return;
        event.preventDefault();
        latest.current(direction);
      },
      { signal },
    );
    if (pinch) {
      const inside = (event: Event) =>
        event.target instanceof Node && !!surface.current?.contains(event.target);
      const options = { passive: false, signal };
      // Chrome reports a trackpad pinch as a control-wheel; WebKit sends gesture events.
      let travelled = 0;
      window.addEventListener(
        "wheel",
        (event) => {
          if (!event.ctrlKey || !event.deltaY || !event.cancelable || !inside(event)) return;
          event.preventDefault();
          travelled += event.deltaY;
          if (Math.abs(travelled) < 40) return;
          latest.current(travelled < 0 ? 1 : -1);
          travelled = 0;
        },
        options,
      );
      let reference: number | undefined;
      window.addEventListener(
        "gesturestart",
        (event) => {
          if (!inside(event)) return;
          event.preventDefault();
          reference = 1;
        },
        options,
      );
      window.addEventListener(
        "gesturechange",
        (event) => {
          if (reference === undefined) return;
          event.preventDefault();
          const scale = (event as Event & { scale: number }).scale;
          if (!Number.isFinite(scale) || scale <= 0) return;
          if (scale / reference >= 1.15) latest.current(1);
          else if (scale / reference <= 1 / 1.15) latest.current(-1);
          else return;
          reference = scale;
        },
        options,
      );
      window.addEventListener("gestureend", () => { reference = undefined; }, { signal });
    }
    return () => controller.abort();
  }, [surface, enabled, pinch]);
}
