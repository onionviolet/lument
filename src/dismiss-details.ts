type DisclosureLike = {
  open: boolean;
  contains(node: unknown): boolean;
  querySelector?(selector: string): { focus(): void } | null;
};

/**
 * Makes a `<details>` popover behave like a menu: a press outside it or
 * Escape closes it. Escape is marked handled so a wider Escape (leaving focus
 * view) waits for the next press. Returns the cleanup.
 */
export function bindDetailsDismiss(details: DisclosureLike, root: EventTarget = document) {
  const outside = (event: Event) => {
    if (details.open && !details.contains(event.target)) details.open = false;
  };
  const escape = (event: Event) => {
    if (!details.open || (event as KeyboardEvent).key !== "Escape") return;
    details.open = false;
    event.preventDefault();
    details.querySelector?.("summary")?.focus();
  };
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal };
  root.addEventListener("pointerdown", outside, options);
  root.addEventListener("keydown", escape, options);
  return () => listening.abort();
}

/** Callback ref for a dismissible `<details>` (React 19 runs the returned cleanup). */
export function dismissOnOutside(details: HTMLDetailsElement | null) {
  return details ? bindDetailsDismiss(details) : undefined;
}
