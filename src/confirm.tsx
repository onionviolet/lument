// Lumen's own confirmation dialog. The desktop WebView's window.confirm returns a
// Promise at once, which is always truthy, so a bare confirm() never asked anyone.
// askConfirm resolves true only when the learner chooses the confirming button;
// Escape, Cancel, the backdrop, or no mounted host all resolve false.
import { useEffect, useRef, useState } from "react";
import { Modal } from "./ui-core";

import type { Leaving, QuitAnswer } from "./quit";

export type ConfirmOptions = { title?: string; confirmLabel?: string; danger?: boolean };
type Request = ConfirmOptions & { message: string; cancelLabel?: string; middle?: { label: string; press: () => void }; resolve: (answer: boolean) => void };

let show: ((request: Request) => void) | null = null;

export function askConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  if (!show) return Promise.resolve(false);
  const open = show;
  return new Promise((resolve) => open({ ...options, message, resolve }));
}

/** What to do when Lumen is asked to quit and something isn't saved. Escape stays. */
export function askQuit({ failed, lost }: Leaving): Promise<QuitAnswer> {
  const message = `${failed ? `Lumen couldn't save: ${failed.replace(/[.\s]+$/, "")}.` : "Lumen is still saving."} If you quit now, you lose ${lost || "your latest changes"}.`;
  if (!show) { window.alert(message); return Promise.resolve("stay"); }
  const open = show;
  return new Promise((resolve) => open({
    title: "Not everything is saved", message, danger: true, cancelLabel: "Stay", confirmLabel: "Quit without saving",
    middle: { label: "Try again", press: () => resolve("again") }, resolve: (leave) => resolve(leave ? "leave" : "stay"),
  }));
}

export function ConfirmHost() {
  const [queue, setQueue] = useState<Request[]>([]);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    show = (request) => setQueue((all) => [...all, request]);
    return () => {
      show = null;
    };
  }, []);
  const current = queue[0];
  useEffect(() => {
    if (current) cancel.current?.focus();
  }, [current]);
  if (!current) return null;
  const answer = (value: boolean) => {
    current.resolve(value);
    setQueue((all) => all.slice(1));
  };
  return (
    <Modal title={current.title ?? "Please confirm"} close={() => answer(false)}>
      <p className="confirm-message">{current.message}</p>
      <div className="row confirm-actions">
        <button ref={cancel} onClick={() => answer(false)}>
          {current.cancelLabel ?? "Cancel"}
        </button>
        {current.middle && <button onClick={() => { current.middle!.press(); setQueue((all) => all.slice(1)); }}>{current.middle.label}</button>}
        <button className={current.danger ? "danger" : "primary"} onClick={() => answer(true)}>
          {current.confirmLabel ?? "Continue"}
        </button>
      </div>
    </Modal>
  );
}
