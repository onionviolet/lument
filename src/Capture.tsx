import { holdsQuit } from "./slow-jobs";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Workspace, Note, Source } from "./model";
import { id } from "./model";
import { Modal } from "./ui-core";
import { courseLink, safeWebsite } from "./course-workspace";
import { readSourceFile, type ImportedDocument } from "./documents";
import { sourceFileAccept, supportedSourceFile } from "./document-contract";
import { storeMedia } from "./db";
import { addDateLine, captureSuggestions } from "./capture-suggest";
import { CaptureSuggestions } from "./CaptureSuggestions";
import { PreviewNote } from "./preview-note";

export function Capture({
  initialFile,
  reading = false,
  w,
  courseId,
  sourceId,
  revision,
  page,
  quote,
  change,
  close,
}: {
  initialFile?: File;
  reading?: boolean;
  w: Workspace;
  courseId?: string;
  sourceId?: string;
  revision?: string;
  page?: number;
  quote: string;
  change: (note: Note, source?: Source) => boolean | void;
  close: () => void;
}) {
  const [course, setCourse] = useState(courseId || ""),
    [source, setSource] = useState(sourceId || "");
  const [title, setTitle] = useState(""),
    [body, setBody] = useState(""),
    [link, setLink] = useState("");
  const [file, setFile] = useState<ImportedDocument | null>(null),
    [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const courseField = useRef<HTMLSelectElement>(null),
    noteField = useRef<HTMLTextAreaElement>(null);
  const suggestions = useMemo(
    () =>
      captureSuggestions(
        w.courses,
        { title, body, link, fileName: file?.name },
        { courseChosen: !!course, dismissed },
      ),
    [w.courses, title, body, link, file?.name, course, dismissed],
  );
  const controller = useRef<AbortController | null>(null),
    captureId = useRef(id()),
    fileId = useRef(id()),
    revisionId = useRef(id());
  const live = useRef(true),
    pending = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      controller.current?.abort();
    };
  }, []);
  async function read(f: File) {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setFile(null);
    setError("");
    setBusy("Reading selected file…");
    try {
      if (/\.(png|jpe?g|gif|webp)$/i.test(f.name)) {
        if (f.size > 10 * 1024 * 1024)
          throw new Error("Choose a photo up to 10 MB.");
        const original = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(new Error("Could not read this photo."));
          r.readAsDataURL(f);
        });
        if (!/^data:image\/(png|jpeg|gif|webp);base64,/.test(original))
          throw new Error("Choose a PNG, JPEG, GIF or WebP photo.");
        if (!c.signal.aborted && live.current)
          setFile({
            name: f.name,
            modified: f.lastModified,
            original,
            text: "Photo preserved. No transcription or answer key has been inferred.",
          });
      } else {
        if (!supportedSourceFile(f.name))
          throw new Error("Choose a supported document, text file or photo.");
        const document = await readSourceFile(f, c.signal, setBusy);
        if (!c.signal.aborted && live.current) setFile(document);
      }
      if (!c.signal.aborted && live.current)
        setTitle((t) => t || f.name.replace(/\.[^.]+$/, ""));
    } catch (e) {
      if (!c.signal.aborted && live.current) setError((e as Error).message);
    } finally {
      if (!c.signal.aborted && live.current) setBusy("");
    }
  }
  useEffect(() => {
    if (initialFile) void read(initialFile);
  }, [initialFile]);
  function settle(key: string) {
    setDismissed((d) => (d.includes(key) ? d : [...d, key]));
  }
  const save = () => holdsQuit(keep());
  async function keep() {
    if (pending.current || (reading && !file)) return;
    if (link && !safeWebsite(link)) {
      setError("Use a complete http or https link.");
      return;
    }
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const now = Date.now(),
        target = w.courses.find((c) => c.id === course),
        base = w.sources.find((s) => s.id === source);
      const original = file ? await storeMedia(file.original) : undefined;
      if (!live.current) return;
      const attached: Source | undefined = file
        ? {
            id: fileId.current,
            title: title.trim(),
            kind: /^data:image\//.test(file.original)
              ? "Image"
              : file.extraction?.adapter === "pdfjs"
                ? "PDF"
                : file.extraction?.adapter === "mammoth"
                  ? "Word"
                  : /\.(md|markdown)$/i.test(file.name)
                    ? "Markdown"
                    : "Plain text",
            location: file.name,
            author: file.author || "",
            missing: false,
            current: revisionId.current,
            revisions: [
              {
                id: revisionId.current,
                text: file.text,
                original: original!,
                name: file.name,
                created: now,
                modified: file.modified,
                ...(file.extraction ? { extraction: file.extraction } : {}),
              },
            ],
          }
        : undefined;
      const note: Note = {
        id: captureId.current,
        title: title.trim(),
        body: [
          target ? courseLink(target) : "",
          link
            ? `[${title.trim().replace(/[\[\]]/g, "")}](${safeWebsite(link)})`
            : "",
          body.trim(),
        ]
          .filter(Boolean)
          .join("\n\n"),
        created: now,
        updated: now,
        authorship: "learner",
        reviewed: true,
        ...(attached || base
          ? {
              sourceId: attached?.id || base?.id,
              sourceRevision:
                attached?.current ||
                (source === sourceId ? revision : undefined) ||
                base?.current,
            }
          : {}),
        ...(base && !attached && source === sourceId && page
          ? { sourcePage: page }
          : {}),
        ...(quote &&
        base &&
        !attached &&
        source === sourceId &&
        (!revision || base.revisions.some((r) => r.id === revision))
          ? { excerpt: quote }
          : {}),
      };
      // Refused: the words stay here, and a message says why.
      if (change(note, attached) !== false) close();
    } catch (e) {
      if (live.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (live.current) setSaving(false);
    }
  }
  function dismiss() {
    if (!saving) close();
  }
  const attachment = (
    <div
      className="capture-drop"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f && !saving) void read(f);
      }}
    >
      <label>
        {reading ? "Choose a reading file" : "Attach a document or photo"}
        <input
          type="file"
          disabled={saving}
          accept={sourceFileAccept + ",.png,.jpg,.jpeg,.gif,.webp"}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void read(f);
            e.target.value = "";
          }}
        />
      </label>
      <p className="muted small">
        {reading
          ? "Drop one file here. Lumen keeps a copy of the original."
          : "Drop one file here. Originals stay preserved. Photos need transcription before they can become questions."}
      </p>
    </div>
  );
  return (
    <Modal title={reading ? "Add reading" : "Quick capture"} close={dismiss}>
      <fieldset disabled={saving} className="capture-fields">
        <p className="muted">
          {reading
            ? "Choose a file and confirm which course it belongs to."
            : "Keep a thought, passage, link or file. Review the destination before saving."}
        </p>
        {reading && attachment}
        <label>
          {reading ? "Reading title" : "Capture title"}
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={300}
          />
        </label>
        <div className="capture-targets">
          <label>
            Course
            <select
              ref={courseField}
              value={course}
              onChange={(e) => {
                setCourse(e.target.value);
                setSource("");
              }}
            >
              <option value="">Uncategorized</option>
              {w.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          {!reading && (
            <label>
              Source context
              <select
                value={source}
                disabled={!!file}
                onChange={(e) => setSource(e.target.value)}
              >
                <option value="">Standalone note</option>
                {w.sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {quote && source === sourceId && !file && (
          <blockquote>
            <p>{quote}</p>
            <span className="muted small">
              Selected passage · revision {revision?.slice(0, 8) || "current"}
              {page ? ` · page ${page}` : ""}
            </span>
          </blockquote>
        )}
        <label>
          Note
          <textarea
            ref={noteField}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Your own words, questions or next step"
          />
        </label>
        <label>
          Website or source link
          <input
            type="url"
            placeholder="https://…"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
        </label>
        {suggestions.length > 0 && (
          <CaptureSuggestions
            suggestions={suggestions}
            apply={(s) => {
              settle(s.key);
              if (s.kind === "course") {
                setCourse(s.courseId);
                setSource("");
                setTimeout(() => courseField.current?.focus());
              } else {
                setBody((b) => addDateLine(b, s.line));
                setTimeout(() => noteField.current?.focus());
              }
            }}
            dismiss={(s) => {
              settle(s.key);
              setTimeout(() => noteField.current?.focus());
            }}
          />
        )}
        {!reading && attachment}
        {busy && (
          <p role="status">
            {busy}{" "}
            <button
              onClick={() => {
                controller.current?.abort();
                setBusy("");
              }}
            >
              Cancel reading
            </button>
          </p>
        )}
        {file && (
          <section className="panel">
            <div className="row between">
              <strong>{file.name}</strong>
              <button disabled={saving} onClick={() => setFile(null)}>
                Remove attachment
              </button>
            </div>
            {/^data:image\//.test(file.original) ? (
              <img
                className="capture-photo"
                src={file.original}
                alt="Selected photo preview"
              />
            ) : (
              <>
                <pre className="capture-preview">{file.text.slice(0, 5000)}</pre>
                <PreviewNote total={file.text.length} shown={5000} />
              </>
            )}
            {file.extraction?.warnings.map((s, i) => (
              <p className="warning small" key={i}>
                {s}
              </p>
            ))}
          </section>
        )}
        {error && (
          <p role="alert" className="warning">
            {error}
          </p>
        )}
        <div className="row wrap">
          <button
            className="primary"
            disabled={
              !title.trim() ||
              (reading && !file) ||
              (!body.trim() && !file && !link.trim() && !quote) ||
              !!busy ||
              saving
            }
            onClick={() => void save()}
          >
            {saving
              ? "Preparing capture…"
              : reading
                ? "Save reading"
                : "Save capture"}
          </button>
          <button disabled={saving} onClick={dismiss}>
            Cancel capture
          </button>
        </div>
        <p className="muted small">
          The save bar confirms when the capture is stored on this device.
          Nothing is sent to a model.
        </p>
      </fieldset>
    </Modal>
  );
}
