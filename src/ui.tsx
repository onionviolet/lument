import Markdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
export function Rich({ text, image }: { text: string; image?: string }) {
  return (
    <div className="rich">
      <Markdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          img: ({ src, alt }) => (
            <span className="warning small">
              External image omitted: {alt || src}. Add an image attachment to
              keep it local.
            </span>
          ),
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
      {image && (
        <img className="card-image" src={image} alt="Study card attachment" />
      )}
    </div>
  );
}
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
    const shell = document.querySelector<HTMLElement>(".app-shell");
    if (shell) shell.inert = true;
    dialog.current
      ?.querySelector<HTMLElement>("input:not([type=file]),textarea,select")
      ?.focus();
    return () => {
      if (shell) shell.inert = false;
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
