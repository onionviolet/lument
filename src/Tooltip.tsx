// One tooltip for the whole app. Any element with `data-tip` gets it, and so does any
// icon-only button through its aria-label. A first line break makes a peek: a bold
// title with detail lines under it. `data-keys` shows a shortcut.
// The bubble is visual only (aria-hidden); the element keeps its own accessible name.
import { useEffect, useState } from "react";

interface Tip {
  lines: string[];
  keys?: string;
  x: number;
  y: number;
  below: boolean;
}
const FIRST_DELAY = 450;
const PEEK_DELAY = 600;
// Moving to a neighbour within this window opens its tip at once.
const WARM = 400;

function target(node: EventTarget | null): HTMLElement | null {
  const el = node instanceof Element ? node : null;
  const tipped = el?.closest<HTMLElement>("[data-tip]");
  if (tipped?.dataset.tip) return tipped;
  const button = el?.closest<HTMLElement>("button[aria-label], a[aria-label]");
  return button && !button.textContent?.trim() ? button : null;
}

export default function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    let timer = 0;
    let current: HTMLElement | null = null;
    let shown = false;
    let lastHide = 0;
    // A clicked control stays quiet until the pointer leaves it.
    let pressed: HTMLElement | null = null;
    const press = (e: PointerEvent) => {
      pressed = target(e.target);
      hide();
    };
    const hide = () => {
      clearTimeout(timer);
      if (shown) lastHide = Date.now();
      shown = false;
      current = null;
      setTip(null);
    };
    const show = (el: HTMLElement) => {
      if (!el.isConnected) return;
      const text = el.dataset.tip || el.getAttribute("aria-label") || "";
      const r = el.getBoundingClientRect();
      const below = r.top < 96;
      shown = true;
      setTip({
        lines: text.split("\n").filter(Boolean),
        keys: el.dataset.keys,
        x: Math.min(Math.max(r.left + r.width / 2, 12), window.innerWidth - 12),
        y: below ? r.bottom + 8 : r.top - 8,
        below,
      });
    };
    const arm = (el: HTMLElement | null, wait: number) => {
      if (el === current) return;
      hide();
      if (!el) return;
      current = el;
      timer = window.setTimeout(() => show(el), wait);
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = target(e.target);
      if (el && el === pressed) return;
      pressed = null;
      const warm = Date.now() - lastHide < WARM || shown;
      arm(el, warm ? 0 : el?.dataset.tip?.includes("\n") ? PEEK_DELAY : FIRST_DELAY);
    };
    const focus = (e: FocusEvent) => {
      const el = target(e.target);
      // Keyboard focus only; a click already shows what the control does.
      if (el && (e.target as Element).matches(":focus-visible")) arm(el, 0);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerdown", press);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", key);
    document.addEventListener("scroll", hide, true);
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", key);
      document.removeEventListener("scroll", hide, true);
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, []);
  if (!tip) return null;
  const peek = tip.lines.length > 1;
  return (
    <div
      className={"tip" + (tip.below ? " below" : "") + (peek ? " peek" : "")}
      style={{ left: tip.x, top: tip.y }}
      aria-hidden="true"
    >
      <span className="tip-text">
        {tip.lines.map((line, i) =>
          peek && i === 0 ? <strong key={i}>{line}</strong> : <span key={i}>{line}</span>,
        )}
      </span>
      {tip.keys && <kbd>{tip.keys}</kbd>}
    </div>
  );
}
