// A link can name one place in a page: a missed question, a cited passage, a card. Going there wins over where the page
// was last read.
let jumped = -Infinity;
export function jumpTo(el: Element | null | undefined, block: ScrollLogicalPosition = "start") { if (!el) return; jumped = performance.now(); el.scrollIntoView?.({ block }); }
/** True while the page that is opening has already gone to its own place. */
export const justJumped = () => performance.now() - jumped < 200;
// Puts a page back to where it was read. The text may still be loading, so it keeps trying until it holds still,
// time runs out, or the learner scrolls.
export function settleAt(y: number, done: () => void, most = 2500): () => void {
  const from = performance.now(), until = from + most, signs = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  let held = 0, over = false;
  const stop = () => { if (over) return; over = true; for (const s of signs) window.removeEventListener(s, stop); done(); };
  const step = () => {
    if (over) return;
    if (jumped >= from) return stop();
    if (Math.abs(window.scrollY - y) > 1) { window.scrollTo(0, y); held = 0; } else held++;
    if (held > 20 || performance.now() > until) stop(); else requestAnimationFrame(step);
  };
  for (const s of signs) window.addEventListener(s, stop, { passive: true });
  step();
  return stop;
}
/** How much of the window the tabs and the path cover. Nothing in the full-page views. */
export const frameTop = () => (typeof document === "undefined" ? 0 : document.querySelector(".path-bar")?.getBoundingClientRect().bottom ?? 0);
