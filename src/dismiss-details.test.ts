import { describe, expect, it } from "vitest";
import { bindDetailsDismiss } from "./dismiss-details";

function setup() {
  const root = new EventTarget();
  const inside = new EventTarget();
  const outside = new EventTarget();
  let focused = false;
  const details = {
    open: true,
    contains: (node: unknown) => node === inside,
    querySelector: () => ({ focus: () => (focused = true) }),
  };
  const stop = bindDetailsDismiss(details, root);
  const press = (target: EventTarget) => {
    const event = new Event("pointerdown");
    Object.defineProperty(event, "target", { value: target });
    root.dispatchEvent(event);
  };
  const key = (name: string) => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { key: name });
    root.dispatchEvent(event);
    return event;
  };
  return { details, stop, press, key, inside, outside, focused: () => focused };
}

describe("dismissible menu popovers", () => {
  it("closes on a press outside, not inside", () => {
    const t = setup();
    t.press(t.inside);
    expect(t.details.open).toBe(true);
    t.press(t.outside);
    expect(t.details.open).toBe(false);
  });

  it("closes on Escape, returns focus to the summary and claims the key", () => {
    const t = setup();
    expect(t.key("Enter").defaultPrevented).toBe(false);
    const escape = t.key("Escape");
    expect(t.details.open).toBe(false);
    expect(escape.defaultPrevented).toBe(true);
    expect(t.focused()).toBe(true);
    // A closed menu leaves Escape for others, such as leaving focus view.
    expect(t.key("Escape").defaultPrevented).toBe(false);
  });

  it("stops listening after cleanup", () => {
    const t = setup();
    t.stop();
    t.press(t.outside);
    expect(t.details.open).toBe(true);
  });
});
