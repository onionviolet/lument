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
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLElement>(null),
    previous = useRef(document.activeElement as HTMLElement);
  useEffect(() => {
    // Dialogs can stack (a confirmation over a note); the shell stays inert until the last closes.
    const shell = document.querySelector<HTMLElement>(".app-shell");
    openModals++;
    if (shell) shell.inert = true;
    dialog.current
      ?.querySelector<HTMLElement>("input:not([type=file]),textarea,select")
      ?.focus();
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
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          if (e.key === "Tab") {
            const els = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>(
                "button,input,select,textarea,[href]",
              ),
            ).filter((x) => !x.hasAttribute("disabled"));
            const i = els.indexOf(document.activeElement as HTMLElement);
            if (e.shiftKey && i === 0) {
              e.preventDefault();
              els.at(-1)?.focus();
            } else if (!e.shiftKey && i === els.length - 1) {
              e.preventDefault();
              els[0]?.focus();
            }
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
