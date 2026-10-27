import { InteractiveExample } from "./InteractiveExample";
import { useEffect, useRef, useState } from "react";
import { Plus, ArrowLeft, BookOpen, FileText, Save } from "lucide-react";
import {
  type Workspace,
  type Source,
  type Note,
  type Course,
  type Activity,
  type DocumentExtraction,
  id,
  newSet,
} from "./model";
import { Rich, Modal, Empty, date, MediaImage } from "./ui";
import { numeric } from "./engine";
import { download } from "./storage";
import { getBlob, storeMedia } from "./db";
import { isRef, refHash } from "./media";
import { readSourceFile, type ImportedDocument } from "./documents";
import { sourceFileAccept, supportedSourceFile } from "./document-contract";
import {
  backlinks,
  hasTag,
  resolveWikilinks,
  tagsOf,
  withHistory,
} from "./note-links";
export function Sources({
  w,
  selected,
  initialRevision,
  initialPage,
  initialNoteId,
  onNoteClose,
  change,
  open,
  notify,
  createCards,
  assist,
  createQuestions,
}: {
  w: Workspace;
  selected?: string;
  initialRevision?: string;
  initialPage?: number;
  initialNoteId?: string;
  onNoteClose?: () => void;
  change: (w: Workspace) => void;
  open: (id?: string, revision?: string, page?: number) => void;
  notify: (s: string) => void;
  createCards: (n: Note) => void;
  createQuestions: (source: import("./assessment").QuestionSource) => void;
  assist: (context: import("./model").ContextItem[]) => void;
}) {
  const [adding, sa] = useState(false),
    [title, st] = useState(""),
    [text, sx] = useState(""),
    [location, sl] = useState(""),
    [note, sn] = useState<Note | null>(
      () => w.notes.find((n) => n.id === initialNoteId) || null,
    ),
    [inventory, si] = useState<File[]>([]),
    [revision, sr] = useState(initialRevision || "");
  const [pageNumber, setPageNumber] = useState(initialPage || 1);
  const [reading, setReading] = useState("");
  const [notePreview, setNotePreview] = useState(false);
  const [tagFilter, setTagFilter] = useState("");
  const [importError, setImportError] = useState("");
  const [pending, setPending] = useState<{
    file: ImportedDocument;
    existing?: Source;
    path?: string;
  } | null>(null);
  const importController = useRef<AbortController | null>(null);
  const latest = useRef(w);
  latest.current = w;
  useEffect(() => () => importController.current?.abort(), []);
  const container = useRef<HTMLDivElement>(null);
  const s = w.sources.find((s) => s.id === selected),
    r = s?.revisions.find((r) => r.id === (revision || s.current));
  function addText(
    t: string,
    name: string,
    original = t,
    modified = Date.now(),
    existing?: Source,
    selectedPath?: string,
    extraction?: DocumentExtraction,
    documentTitle?: string,
    documentAuthor?: string,
  ) {
    const w = latest.current;
    if (existing) {
      const current = w.sources.find((x) => x.id === existing!.id);
      if (!current) {
        notify("The source was removed while reading. Nothing was imported.");
        return;
      }
      existing = current;
    }
    const rid = id();
    const kind =
      extraction?.adapter === "pdfjs"
        ? "PDF"
        : extraction?.adapter === "mammoth"
          ? "Word"
          : /\.(md|markdown)$/i.test(name)
            ? "Markdown"
            : "Plain text";
    const nextRevision = {
      id: rid,
      text: t,
      original,
      name,
      modified,
      created: Date.now(),
      ...(extraction ? { extraction } : {}),
    };
    const source: Source = existing
      ? {
          ...existing,
          kind,
          current: rid,
          missing: false,
          revisions: [...existing.revisions, nextRevision],
        }
      : {
          id: id(),
          title:
            documentTitle?.trim() ||
            name.replace(/\.(md|txt|markdown|pdf|docx)$/i, ""),
          location: selectedPath || location || name,
          author: documentAuthor || "",
          kind,
          current: rid,
          missing: false,
          revisions: [nextRevision],
        };
    change({
      ...w,
      sources: existing
        ? w.sources.map((x) => (x.id === existing.id ? source : x))
        : [...w.sources, source],
    });
    sa(false);
    st("");
    sx("");
    sr("");
    setPageNumber(1);
    open(source.id);
  }
  function cancelImport() {
    importController.current?.abort();
    importController.current = null;
    setReading("");
    setPending(null);
  }
  async function ingest(f: File, existing?: Source) {
    cancelImport();
    sa(false);
    setImportError("");
    const controller = new AbortController();
    importController.current = controller;
    try {
      const file = await readSourceFile(f, controller.signal, setReading);
      if (controller.signal.aborted) return;
      // Exact original bytes go to the media store; the revision keeps a ref.
      file.original = await storeMedia(file.original);
      setReading("");
      if (file.extraction)
        setPending({ file, existing, path: f.webkitRelativePath });
      else
        addText(
          file.text,
          file.name,
          file.original,
          file.modified,
          existing,
          f.webkitRelativePath,
        );
    } catch (e) {
      if (!controller.signal.aborted) {
        const message = (e as Error).message;
        setImportError(message);
        setReading("");
        notify(message);
      }
    }
  }
  function closeNote() {
    sn(null);
    setNotePreview(false);
    onNoteClose?.();
  }
  function keepNote(n: Note, snapshot = false) {
    const saved = withHistory(
      w.notes.find((x) => x.id === n.id),
      { ...n, updated: Date.now() },
      snapshot,
    );
    sn(saved);
    change({
      ...w,
      notes: w.notes.some((x) => x.id === n.id)
        ? w.notes.map((x) => (x.id === n.id ? saved : x))
        : [...w.notes, saved],
    });
  }
  function newNote(excerpt = "") {
    sn({
      id: id(),
      title: s ? "Notes · " + s.title : "Untitled note",
      body: "",
      sourceId: s?.id,
      sourceRevision: r?.id,
      ...(r?.extraction?.pages ? { sourcePage: pageNumber } : {}),
      excerpt,
      created: Date.now(),
      updated: Date.now(),
      authorship: "learner",
      reviewed: true,
    });
  }
  const notes = w.notes.filter((n) => !selected || n.sourceId === selected);
  const allTags = [...new Set(notes.flatMap((n) => tagsOf(n.body)))].sort();
  const shownNotes = tagFilter
    ? notes.filter((n) => hasTag(n, tagFilter))
    : notes;
  return (
    <>
      <div className="row between page-top">
        <div>
          <span className="eyebrow">YOUR MATERIAL, PRESERVED</span>
          <h1>{s ? s.title : "Sources & notes"}</h1>
        </div>
        <div className="row">
          <button onClick={() => newNote()}>New note</button>
          <button className="primary" onClick={() => sa(true)}>
            <Plus size={18} />
            Add source
          </button>
        </div>
      </div>
      {reading && (
        <div className="panel" role="status" aria-live="polite">
          <p>{reading}</p>
          <button onClick={cancelImport}>Cancel document reading</button>
        </div>
      )}
      {importError && (
        <p className="warning" role="alert">
          {importError}
        </p>
      )}
      {s ? (
        <>
          <button
            className="quiet"
            onClick={() => {
              open();
              sr("");
            }}
          >
            <ArrowLeft size={18} />
            All sources
          </button>
          {s.kind === "Image" && r && (
            <MediaImage
              className="captured-original"
              value={r.original}
              alt={s.title}
            />
          )}
          <div className="reading-layout">
            <div>
              <div className="panel source-meta">
                <span className="badge">{s.kind} · original preserved</span>
                <label>
                  Title
                  <input
                    value={s.title}
                    onChange={(e) =>
                      change({
                        ...w,
                        sources: w.sources.map((x) =>
                          x.id === s.id ? { ...s, title: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Location / source link
                  <input
                    value={s.location}
                    onChange={(e) =>
                      change({
                        ...w,
                        sources: w.sources.map((x) =>
                          x.id === s.id
                            ? { ...s, location: e.target.value }
                            : x,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Author
                  <input
                    value={s.author}
                    onChange={(e) =>
                      change({
                        ...w,
                        sources: w.sources.map((x) =>
                          x.id === s.id ? { ...s, author: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Revision
                  <select
                    value={r?.id}
                    onChange={(e) => {
                      open(s.id, e.target.value, 1);
                    }}
                  >
                    {s.revisions.map((x, i) => (
                      <option key={x.id} value={x.id}>
                        Revision {i + 1} · {date(x.created)}
                        {x.id === s.current ? " · current" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="row wrap">
                  <button
                    onClick={() => {
                      if (r && isRef(r.original))
                        getBlob(refHash(r.original)).then((b) => {
                          if (!b) {
                            notify("This original's stored file is missing.");
                            return;
                          }
                          const u = URL.createObjectURL(b.blob);
                          const a = document.createElement("a");
                          a.href = u;
                          a.download = r.name;
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(u), 1000);
                        });
                      else if (r?.original.startsWith("data:")) {
                        const a = document.createElement("a");
                        a.href = r.original;
                        a.download = r.name;
                        a.click();
                      } else
                        download(
                          r?.name || s.title,
                          r?.original || "",
                          "text/plain",
                        );
                    }}
                  >
                    Download original
                  </button>
                  {/^https?:\/\//.test(s.location) && (
                    <a
                      className="button"
                      href={s.location}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open external source
                    </a>
                  )}
                  <label className="file small">
                    Add file revision
                    <input
                      type="file"
                      accept={sourceFileAccept}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) ingest(f, s);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <button
                    onClick={() =>
                      change({
                        ...w,
                        sources: w.sources.map((x) =>
                          x.id === s.id ? { ...s, missing: !s.missing } : x,
                        ),
                      })
                    }
                  >
                    {s.missing
                      ? "Mark available"
                      : "Mark external original missing"}
                  </button>
                </div>
                {s.missing && (
                  <p className="warning">
                    The external original is marked missing. Saved copies,
                    revisions and notes remain available.
                  </p>
                )}
                <p className="muted small">
                  Files are copied only when you choose them. External folders
                  are never modified. Browser copies cannot automatically detect
                  later filesystem changes.
                </p>
              </div>
              {r?.extraction && (
                <div className="panel extraction-details">
                  <h2>Reading extracted text</h2>
                  {r.extraction.warnings.map((warning, i) => (
                    <p className="muted small" key={i}>
                      {warning}
                    </p>
                  ))}
                  {r.extraction.pages && (
                    <label>
                      PDF page
                      <select
                        aria-label="PDF page"
                        value={pageNumber}
                        onChange={(e) =>
                          open(s.id, r?.id, Number(e.target.value))
                        }
                      >
                        {r.extraction.pages.map((p) => (
                          <option key={p.number} value={p.number}>
                            Page {p.number}
                            {!p.text ? " · no text found" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    onClick={() =>
                      download(r.name + ".txt", r.text, "text/plain")
                    }
                  >
                    Export extracted text
                  </button>
                </div>
              )}
              <article ref={container} className="panel source-reader">
                {r?.extraction ? (
                  <>
                    {r.extraction.pages && <h2>Page {pageNumber}</h2>}
                    <div className="document-text">
                      {r.extraction.pages
                        ? r.extraction.pages.find(
                            (p) => p.number === pageNumber,
                          )?.text ||
                          "No text found on this page. Read the downloaded original for images or scanned content."
                        : r.text}
                    </div>
                  </>
                ) : (
                  <Rich
                    text={
                      r?.text ||
                      "This is a link-only source. Open its location to read the original."
                    }
                  />
                )}
              </article>
              <div className="row wrap">
                <button
                  onClick={() => {
                    const selection = window.getSelection();
                    const excerpt = selection?.toString() || "";
                    if (
                      !excerpt ||
                      !container.current?.contains(
                        selection?.anchorNode || null,
                      )
                    ) {
                      notify(
                        "Select a passage in the source first, then save it as a highlight.",
                      );
                      return;
                    }
                    newNote(excerpt);
                  }}
                >
                  Save selected passage / highlight
                </button>
                <button
                  disabled={!r?.text}
                  onClick={() => {
                    const selection = window.getSelection();
                    const passage = container.current?.contains(
                      selection?.anchorNode || null,
                    )
                      ? selection?.toString()
                      : "";
                    const text =
                      passage ||
                      (r?.extraction?.pages?.find(
                        (p) => p.number === pageNumber,
                      )?.text ??
                        r!.text);
                    createQuestions({
                      id: s.id,
                      revision: r!.id,
                      title: s.title,
                      excerpt: text,
                      ...(r?.extraction?.pages ? { page: pageNumber } : {}),
                    });
                  }}
                >
                  Create questions from passage
                </button>
                <button onClick={() => newNote()}>
                  Take a source-linked note
                </button>
                <button
                  disabled={!w.preferences.aiEnabled || !r?.text}
                  onClick={() => {
                    const selection = window.getSelection();
                    const passage = container.current?.contains(
                      selection?.anchorNode || null,
                    )
                      ? selection?.toString()
                      : "";
                    assist([
                      {
                        kind: "source",
                        id: s.id,
                        title:
                          s.title +
                          (r?.extraction?.pages ? ` · page ${pageNumber}` : ""),
                        text:
                          passage ||
                          (
                            r!.extraction?.pages?.find(
                              (p) => p.number === pageNumber,
                            )?.text ?? r!.text
                          )
                            .split(/\n\s*\n/)
                            .filter(Boolean)
                            .slice(0, 2)
                            .join("\n\n")
                            .slice(0, 6000) ||
                          "",
                        revision: r!.id,
                        ...(r?.extraction?.pages
                          ? { sourcePage: pageNumber }
                          : {}),
                      },
                    ]);
                  }}
                >
                  Explore with AI
                </button>
              </div>
              <p className="muted small">
                AI is optional and disabled by default. Configure permitted
                models in Settings.
              </p>
            </div>
            <aside>
              <h2>Notes in context</h2>
              {notes.length ? (
                notes.map((n) => (
                  <button
                    className="panel note-card"
                    key={n.id}
                    onClick={() => sn(n)}
                  >
                    <span className="badge">
                      {n.authorship}
                      {!n.reviewed ? " · unreviewed" : ""}
                    </span>
                    <h3>{n.title}</h3>
                    <p>{n.body.slice(0, 130) || n.excerpt}</p>
                    {n.sourceRevision !== s.current && (
                      <span className="warning small">
                        Source has a newer revision. This note retains its
                        original context.
                      </span>
                    )}
                  </button>
                ))
              ) : (
                <p className="muted">
                  Keep your own wording, questions and highlights here.
                </p>
              )}
            </aside>
          </div>
        </>
      ) : (
        <>
          <div className="source-grid">
            {w.sources.map((s) => (
              <button
                className="panel source-card"
                key={s.id}
                onClick={() => {
                  sr("");
                  open(s.id);
                }}
              >
                <FileText size={22} />
                <span className="badge">{s.kind}</span>
                <h2>{s.title}</h2>
                <p className="muted truncate">{s.location}</p>
                <span>
                  {s.revisions.length} preserved revision
                  {s.revisions.length !== 1 ? "s" : ""}
                  {s.missing ? " · external original missing" : ""}
                </span>
              </button>
            ))}
          </div>
          {!w.sources.length && (
            <Empty title="Bring something you want to understand">
              <p>
                Bring PDF, Word, Markdown or plain text. Your originals and your
                notes remain separate.
              </p>
            </Empty>
          )}
          <h2>Your notes</h2>
          {allTags.length > 0 && (
            <div className="row wrap small" aria-label="Filter notes by tag">
              <button
                className={tagFilter ? "" : "primary"}
                onClick={() => setTagFilter("")}
              >
                All
              </button>
              {allTags.map((t) => (
                <button
                  key={t}
                  className={tagFilter === t ? "primary" : ""}
                  aria-pressed={tagFilter === t}
                  onClick={() => setTagFilter(tagFilter === t ? "" : t)}
                >
                  #{t}
                </button>
              ))}
            </div>
          )}
          <div className="source-grid">
            {shownNotes.map((n) => (
              <button
                className="panel note-card"
                key={n.id}
                onClick={() => sn(n)}
              >
                <span className="badge">{n.authorship}</span>
                <h3>{n.title}</h3>
                <p>{n.body.slice(0, 130)}</p>
              </button>
            ))}
          </div>
        </>
      )}
      {adding && (
        <Modal
          title="Add a source"
          close={() => {
            cancelImport();
            sa(false);
          }}
        >
          <p>
            Read a selected file or inventory a folder. Nothing is copied from a
            folder until you select a file below.
          </p>
          <label className="file">
            Choose PDF, Word or a text / Markdown file
            <input
              type="file"
              accept={sourceFileAccept}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) ingest(f);
                e.target.value = "";
              }}
            />
          </label>
          <label className="file">
            Inventory a selected folder
            <input
              type="file"
              {...({ webkitdirectory: "" } as any)}
              multiple
              onChange={(e) =>
                si(
                  Array.from(e.target.files || []).filter((f) =>
                    supportedSourceFile(f.name),
                  ),
                )
              }
            />
          </label>
          {inventory.length > 0 && (
            <div className="preview-list">
              <p>
                {inventory.length} supported files found. Select one to copy
                into Lumen.
              </p>
              {inventory.map((f, i) => (
                <button
                  key={i}
                  onClick={() => {
                    sl(f.webkitRelativePath);
                    ingest(f);
                  }}
                >
                  {f.webkitRelativePath || f.name}
                </button>
              ))}
            </div>
          )}
          <hr />
          <label>
            Title
            <input
              autoFocus
              value={title}
              onChange={(e) => st(e.target.value)}
            />
          </label>
          <label>
            Location / link (optional)
            <input
              value={location}
              onChange={(e) => sl(e.target.value)}
              placeholder="Book chapter, note path, or URL"
            />
          </label>
          <label>
            Original text
            <textarea
              className="import-text"
              value={text}
              onChange={(e) => sx(e.target.value)}
              placeholder="# A passage worth keeping"
            />
          </label>
          <div className="row">
            <button
              className="primary"
              disabled={!title.trim() || !text.trim()}
              onClick={() => addText(text, title + ".md")}
            >
              Preserve text source
            </button>
            <button
              disabled={!title.trim() || !location.trim()}
              onClick={() => addText("", title)}
            >
              Save link only
            </button>
          </div>
          <p className="muted">
            PDF and Word (.docx) are read on this device, up to 20 MB. Preview
            extracted text before importing. Scanned documents need OCR
            elsewhere. Legacy .doc and slides need a PDF or text export.
          </p>
        </Modal>
      )}
      {pending && (
        <Modal title="Review document import" close={cancelImport}>
          <h2>{pending.file.title || pending.file.name}</h2>
          <p>
            {pending.file.extraction?.pages
              ? `${pending.file.extraction.pages.length} PDF pages`
              : "Word document"}{" "}
            · {pending.file.text.length.toLocaleString()} extracted characters.
            Nothing has been added yet.
          </p>
          {pending.file.extraction?.warnings.map((warning, i) => (
            <p className="warning small" key={i}>
              {warning}
            </p>
          ))}
          <pre className="document-text import-document-preview">
            {pending.file.text.slice(0, 12000)}
          </pre>
          {pending.file.text.length > 12000 && (
            <p className="muted small">
              Preview shows the first 12,000 characters. All extracted text is
              included when you import.
            </p>
          )}
          <div className="row wrap">
            <button
              className="primary"
              onClick={() => {
                const { file, existing, path } = pending;
                addText(
                  file.text,
                  file.name,
                  file.original,
                  file.modified,
                  existing,
                  path,
                  file.extraction,
                  file.title,
                  file.author,
                );
                setPending(null);
              }}
            >
              {pending.existing
                ? "Preserve document revision"
                : "Preserve document source"}
            </button>
            <button
              onClick={() =>
                download(
                  pending.file.name + ".txt",
                  pending.file.text,
                  "text/plain",
                )
              }
            >
              Download extracted text for review
            </button>
            <button onClick={cancelImport}>Cancel import</button>
          </div>
        </Modal>
      )}
      {note && (
        <Modal
          title={
            w.notes.some((n) => n.id === note.id) ? "Edit note" : "Save a note"
          }
          close={closeNote}
        >
          <span className="badge">
            {note.authorship}
            {note.reviewed ? " · reviewed" : " · unreviewed"}
          </span>
          <label>
            Note title
            <input
              autoFocus
              value={note.title}
              onChange={(e) => keepNote({ ...note, title: e.target.value })}
            />
          </label>
          <InteractiveExample note={note} change={keepNote} />
          {note.excerpt && <blockquote>{note.excerpt}</blockquote>}
          <div className="row wrap" role="tablist" aria-label="Note view">
            <button
              role="tab"
              aria-selected={!notePreview}
              className={notePreview ? "" : "primary"}
              onClick={() => setNotePreview(false)}
            >
              Write
            </button>
            <button
              role="tab"
              aria-selected={notePreview}
              className={notePreview ? "primary" : ""}
              onClick={() => setNotePreview(true)}
            >
              Preview
            </button>
            <button
              onClick={() => {
                const gap = note.body && !note.body.endsWith("\n") ? "\n" : "";
                keepNote({ ...note, body: note.body + gap + "$$\n\n$$\n" });
                setNotePreview(false);
              }}
            >
              Math block
            </button>
          </div>
          {notePreview ? (
            <div className="note-preview">
              <Rich
                text={
                  resolveWikilinks(note.body, w.notes) ||
                  "*Nothing written yet.*"
                }
              />
            </div>
          ) : (
            <label>
              Your note
              <textarea
                className="note-editor"
                value={note.body}
                placeholder="Link notes with [[Note title]]. Tag with #topic or #topic/sub. Math: $x^2$ or $$ blocks."
                onChange={(e) => keepNote({ ...note, body: e.target.value })}
              />
            </label>
          )}
          {tagsOf(note.body).length > 0 && (
            <p className="row wrap small" aria-label="Tags">
              {tagsOf(note.body).map((t) => (
                <span className="badge" key={t}>
                  #{t}
                </span>
              ))}
            </p>
          )}
          {backlinks(note, w.notes).length > 0 && (
            <p className="small">
              Linked from:{" "}
              {backlinks(note, w.notes).map((n, i) => (
                <span key={n.id}>
                  {i > 0 && ", "}
                  <a href={"#note=" + encodeURIComponent(n.id)}>{n.title}</a>
                </span>
              ))}
            </p>
          )}
          {!!note.history?.length && (
            <details className="small">
              <summary>Earlier versions ({note.history.length})</summary>
              <ul>
                {[...note.history].reverse().map((h) => (
                  <li key={h.at}>
                    {new Date(h.at).toLocaleString()} ·{" "}
                    {h.body.length.toLocaleString()} characters{" "}
                    <button
                      onClick={() =>
                        keepNote(
                          { ...note, title: h.title, body: h.body },
                          true,
                        )
                      }
                    >
                      Restore (keeps the current text in history)
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={note.reviewed}
              onChange={(e) =>
                keepNote({ ...note, reviewed: e.target.checked })
              }
            />
            I have reviewed this material
          </label>
          {note.sourceId && (
            <p className="muted">
              Source:{" "}
              {w.sources.find((s) => s.id === note.sourceId)?.title ||
                "Missing source"}{" "}
              · revision {note.sourceRevision?.slice(0, 8)}
              {note.sourcePage ? ` · page ${note.sourcePage}` : ""}
            </p>
          )}
          <div className="row wrap">
            <button
              className="primary"
              onClick={() => {
                const saved = { ...note, updated: Date.now() };
                change({
                  ...w,
                  notes: w.notes.some((n) => n.id === note.id)
                    ? w.notes.map((n) => (n.id === note.id ? saved : n))
                    : [...w.notes, saved],
                });
                closeNote();
              }}
            >
              Save note
            </button>
            <button
              onClick={() => {
                createCards(note);
                closeNote();
              }}
            >
              Create a card from this note
            </button>
            <button
              onClick={() =>
                download(
                  note.title + ".md",
                  (note.sourceId
                    ? `Source: ${w.sources.find((s) => s.id === note.sourceId)?.title || "Missing source"}${note.sourcePage ? ` · page ${note.sourcePage}` : ""} · revision ${note.sourceRevision || "unspecified"}\n\n`
                    : "") +
                    (note.excerpt ? "> " + note.excerpt + "\n\n" : "") +
                    note.body,
                  "text/markdown",
                )
              }
            >
              Export Markdown
            </button>
            {note.sourceId && (
              <button
                onClick={() => {
                  open(note.sourceId, note.sourceRevision, note.sourcePage);
                  setPageNumber(note.sourcePage || 1);
                  sr(note.sourceRevision || "");
                  closeNote();
                }}
              >
                Return to exact source revision
              </button>
            )}
            {w.notes.some((n) => n.id === note.id) && (
              <button
                className="danger"
                onClick={() => {
                  if (confirm("Delete this note?")) {
                    change({
                      ...w,
                      notes: w.notes.filter((n) => n.id !== note.id),
                    });
                    closeNote();
                  }
                }}
              >
                Delete
              </button>
            )}
          </div>
          <p className="muted small">
            Note edits autosave on this device. Watch the save bar before
            closing the app. Save note closes this editor.
          </p>
        </Modal>
      )}
    </>
  );
}
