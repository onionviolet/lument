import { useEffect, useRef, useState } from "react";
import { BookOpen, X } from "lucide-react";
import { Rich } from "../ui";
import { manuscript, type Revision } from "./course-file";

export default function OriginalSource({ revision, citation, assist }: { revision: Revision; citation: string; assist: () => void }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [filename, target] = citation.split("#");
  const source = open ? manuscript(revision.sources[filename]) : undefined;

  useEffect(() => {
    const reader = dialog.current;
    if (!open || !reader) return;
    reader.showModal();
    const heading = reader.querySelector<HTMLElement>("#rehearsal-source-" + target);
    if (heading) {
      const header = reader.querySelector("header");
      reader.scrollTop += heading.getBoundingClientRect().top - reader.getBoundingClientRect().top -
        (header?.getBoundingClientRect().height ?? 0) - 12;
      heading.focus({ preventScroll: true });
    }
    return () => { if (reader.open) reader.close(); };
  }, [open, target, revision.id]);

  function close() {
    dialog.current?.close();
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  return <>
    <button ref={button} aria-haspopup="dialog" onClick={() => { assist(); setOpen(true); }}><BookOpen size={17} aria-hidden /> Original source</button>
    {source && <dialog className="rehearsal-reader" role="dialog" ref={dialog} aria-labelledby="rehearsal-source-title"
      onCancel={event => { event.preventDefault(); close(); }}>
      <header>
        <h2 id="rehearsal-source-title">{source.title}</h2>
        <button onClick={close}><X size={17} aria-hidden /> Back to study</button>
      </header>
      <article aria-label="Full original lesson">
        <Rich text={source.intro} />
        {source.sections.map(section => <section key={section.id} data-current={section.id === target}>
          <h3 tabIndex={-1} id={"rehearsal-source-" + section.id}>{section.title}</h3>
          <Rich text={section.body} />
        </section>)}
      </article>
    </dialog>}
  </>;
}
