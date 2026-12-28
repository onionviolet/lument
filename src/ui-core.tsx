import { useEffect, useRef, useState, type ReactNode } from "react";
import { getBlob } from "./db";
import { isRef, refHash } from "./media";
import { createPortal } from "react-dom";

// Object URLs for stored media, shared and revoked when no view uses them.
const media = new Map<string, { url: Promise<string>; users: number }>();
export function useMediaUrl(value?: string) {
  const [url, setUrl] = useState(isRef(value) ? "" : value || "");
  useEffect(() => {
    if (!isRef(value)) {
      setUrl(value || "");
      return;
    }
    const hash = refHash(value);
    let entry = media.get(hash);
    if (!entry) {
      entry = {
        users: 0,
        url: getBlob(hash).then(
          (b) => (b ? URL.createObjectURL(b.blob) : "missing:"),
          () => "missing:",
        ),
      };
      media.set(hash, entry);
    }
    entry.users++;
    let live = true;
    entry.url.then((u) => live && setUrl(u));
    return () => {
      live = false;
      if (--entry!.users === 0) {
        media.delete(hash);
        entry!.url.then((u) => u.startsWith("blob:") && URL.revokeObjectURL(u));
      }
    };
  }, [value]);
  return url;
}
export function MediaImage({
  value,
  className,
  alt,
}: {
  value: string;
  className: string;
  alt: string;
}) {
  const url = useMediaUrl(value);
  if (url === "missing:")
    return (
      <span className="warning small">
        {alt}: stored image file is missing.
      </span>
    );
  if (!url)
    return isRef(value) ? (
      <span
        className={className + " media-loading"}
        role="img"
        aria-label={alt}
      />
    ) : null;
  return <img className={className} src={url} alt={alt} />;
}
// A diagram with numbered markers. The active marker is the one being asked
// about; clicking the image reports where, as fractions of its size.
export function DiagramImage({
  value,
  markers,
  region,
  active,
  alt,
  place,
  select,
}: {
  value: string;
  markers: { x: number; y: number; label?: string }[];
  region?: { left: number; top: number; right: number; bottom: number };
  active?: number;
  alt: string;
  place?: (at: { x: number; y: number }) => void;
  select?: (index: number) => void;
}) {
  return (
    <span className={"diagram" + (place ? " placing" : "")}>
      <span
        className="diagram-frame"
        onClick={
          place
            ? (e) => {
                const box = e.currentTarget.getBoundingClientRect();
                const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
                const y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
                place({ x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
              }
            : undefined
        }
      >
        <MediaImage className="card-image diagram-image" value={value} alt={alt} />
        {region && <span className="diagram-region" aria-hidden="true" style={{
          left: `${region.left}%`, top: `${region.top}%`,
          width: `${region.right - region.left}%`, height: `${region.bottom - region.top}%`,
        }} />}
        {markers.map((m, i) =>
          select ? (
            <button
              key={i}
              type="button"
              className="diagram-marker"
              data-active={i === active || undefined}
              style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}
              aria-label={m.label ? `Label ${i + 1}: ${m.label}` : `Label ${i + 1}`}
              onClick={(e) => {
                e.stopPropagation();
                select(i);
              }}
            >
              {i + 1}
            </button>
          ) : (
            <span
              key={i}
              className="diagram-marker"
              data-active={i === active || undefined}
              style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}
              aria-hidden="true"
            >
              {markers.length > 1 ? i + 1 : "?"}
            </span>
          ),
        )}
      </span>
    </span>
  );
}
let openModals = 0;
// Everything Tab can reach inside a dialog. Used for the initial focus fallback and the Tab trap.
export const modalFocusable =
  'button,input,select,textarea,summary,[href],[tabindex]:not([tabindex="-1"])';
// Where Tab or Shift+Tab goes next inside a dialog, or null to let the browser move focus.
// When focus is not on a listed control (the dialog itself, or nothing), Tab enters at the
// first control and Shift+Tab at the last, so focus can never walk out behind the dialog.
export function modalTabTarget<T>(els: T[], active: unknown, shift: boolean): T | null {
  if (!els.length) return null;
  const i = els.indexOf(active as T);
  if (i < 0) return shift ? els[els.length - 1] : els[0];
  if (shift && i === 0) return els[els.length - 1];
  if (!shift && i === els.length - 1) return els[0];
  return null;
}
export function Modal({
  title,
  children,
  close,
  className = "",
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  className?: string;
}) {
  const dialog = useRef<HTMLElement>(null),
    previous = useRef(document.activeElement as HTMLElement);
  useEffect(() => {
    // Dialogs can stack (a confirmation over a note); the shell stays inert until the last closes.
    const shell = document.querySelector<HTMLElement>(".app-shell");
    openModals++;
    if (shell) shell.inert = true;
    // A text field first; else the first control; else the dialog itself, so Esc always
    // reaches the dialog's key handler instead of a body the inert shell can no longer use.
    const box = dialog.current;
    (
      box?.querySelector<HTMLElement>("input:not([type=file]),textarea,select") ??
      Array.from(box?.querySelectorAll<HTMLElement>(modalFocusable) ?? []).find(
        (x) => !x.hasAttribute("disabled"),
      ) ??
      box
    )?.focus();
    return () => {
      openModals--;
      if (shell && !openModals) shell.inert = false;
      previous.current?.focus();
    };
  }, []);
  return createPortal(
    <div className="modal-shade" onClick={close}>
      <section
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={("modal " + className).trim()}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          if (e.key === "Tab") {
            const els = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>(modalFocusable),
            ).filter((x) => !x.hasAttribute("disabled"));
            const next = modalTabTarget(els, document.activeElement, e.shiftKey);
            if (next) {
              e.preventDefault();
              next.focus();
            } else if (!els.length) e.preventDefault();
          }
        }}
      >
        <div className="row between">
          <h2>{title}</h2>
          <button aria-label="Close dialog" onClick={close}>
            ✕
          </button>
        </div>
        {children}
      </section>
    </div>,
    document.body,
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">✦</span>
      <h2>{title}</h2>
      {children}
    </div>
  );
}
export const date = (n: number) =>
  new Date(n).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function TextEntry({
  title,
  initial = "",
  submit,
  close,
}: {
  title: string;
  initial?: string;
  submit: (value: string) => void;
  close: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <Modal title={title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) submit(value.trim());
        }}
      >
        <label>
          Name
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={300}
          />
        </label>
        <div className="row">
          <button className="primary" disabled={!value.trim()}>
            Save name
          </button>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
