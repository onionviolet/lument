// Puts a page back to where it was read. The text may still be loading, so it keeps trying until it holds still,
// time runs out, or the learner scrolls.
export function settleAt(y: number, done: () => void, most = 2500): () => void {
  const until = performance.now() + most, signs = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  let held = 0, over = false;
  const stop = () => { if (over) return; over = true; for (const s of signs) window.removeEventListener(s, stop); done(); };
  const step = () => {
    if (over) return;
    if (Math.abs(window.scrollY - y) > 1) { window.scrollTo(0, y); held = 0; } else held++;
    if (held > 20 || performance.now() > until) stop(); else requestAnimationFrame(step);
  };
  for (const s of signs) window.addEventListener(s, stop, { passive: true });
  step();
  return stop;
}
/** How much of the window the tabs and the path cover. Nothing in the full-page views. */
export const frameTop = () => (typeof document === "undefined" ? 0 : document.querySelector(".path-bar")?.getBoundingClientRect().bottom ?? 0);
