import { useRef, useState } from "react";
import { Plus, ArrowLeft, BookOpen, FileText, Save } from "lucide-react";
import {
  type Workspace,
  type Source,
  type Note,
  type Course,
  type Activity,
  id,
  newSet,
} from "./model";
import { Rich, Modal, Empty, date } from "./ui";
import { numeric } from "./engine";
import { download } from "./storage";
export function Sources({
  w,
  selected,
  initialRevision,
  change,
  open,
  notify,
  createCards,
  assist,
}: {
  w: Workspace;
  selected?: string;
  initialRevision?: string;
  change: (w: Workspace) => void;
  open: (id?: string, revision?: string) => void;
  notify: (s: string) => void;
  createCards: (n: Note) => void;
  assist: (context: import("./model").ContextItem[]) => void;
}) {
  const [adding, sa] = useState(false),
    [title, st] = useState(""),
    [text, sx] = useState(""),
    [location, sl] = useState(""),
    [note, sn] = useState<Note | null>(null),
    [inventory, si] = useState<File[]>([]),
    [revision, sr] = useState(initialRevision || "");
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
  ) {
    const rid = id();
    const source: Source = existing
      ? {
          ...existing,
          current: rid,
          missing: false,
          revisions: [
            ...existing.revisions,
            { id: rid, text: t, original, name, modified, created: Date.now() },
          ],
        }
      : {
          id: id(),
          title: name.replace(/\.(md|txt)$/i, ""),
          location: selectedPath || location || name,
          author: "",
          kind: name.endsWith(".md") ? "Markdown" : "Plain text",
          current: rid,
          missing: false,
          revisions: [
            { id: rid, text: t, original, name, modified, created: Date.now() },
          ],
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
    open(source.id);
  }
  async function ingest(f: File, existing?: Source) {
    try {
      if (!/\.(md|txt|markdown|py|js|ts|csv|tsv)$/i.test(f.name))
        throw new Error(
          "This adapter supports Markdown, plain text, code and CSV / TSV. PDF, Word and slides are not supported yet; export text first.",
        );
      if (f.size > 20 * 1024 * 1024)
        throw new Error("Import text sources up to 20 MB.");
      const original = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(f);
      });
      const text = await f.text();
      addText(
        text,
        f.name,
        original,
        f.lastModified,
        existing,
        f.webkitRelativePath,
      );
    } catch (e) {
      notify((e as Error).message);
    }
  }
  function keepNote(n: Note) {
    const saved = { ...n, updated: Date.now() };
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
      excerpt,
      created: Date.now(),
      updated: Date.now(),
      authorship: "learner",
      reviewed: true,
    });
  }
  const notes = w.notes.filter((n) => !selected || n.sourceId === selected);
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
                  <select value={r?.id} onChange={(e) => sr(e.target.value)}>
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
                      if (r?.original.startsWith("data:")) {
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
                      accept=".md,.txt,.markdown,.py,.js,.ts,.csv,.tsv"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) ingest(f, s);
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
              <article ref={container} className="panel source-reader">
                <Rich
                  text={
                    r?.text ||
                    "This is a link-only source. Open its location to read the original."
                  }
                />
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
                        title: s.title,
                        text:
                          passage ||
                          r!.text
                            .split(/\n\s*\n/)
                            .filter(Boolean)
                            .slice(0, 2)
                            .join("\n\n")
                            .slice(0, 6000) ||
                          "",
                        revision: r!.id,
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
                Start with Markdown or plain text. Your originals and your notes
                remain separate.
              </p>
            </Empty>
          )}
          <h2>Your notes</h2>
          <div className="source-grid">
            {notes.map((n) => (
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
        <Modal title="Add a source" close={() => sa(false)}>
          <p>
            Read a selected file or inventory a folder. Nothing is copied from a
            folder until you select a file below.
          </p>
          <label className="file">
            Choose a text / Markdown file
            <input
              type="file"
              accept=".md,.txt,.markdown,.py,.js,.ts,.csv,.tsv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) ingest(f);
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
                    /\.(md|txt|markdown|py|js|ts|csv|tsv)$/i.test(f.name),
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
            PDF, Word and slides need a text export for this version. Lumen does
            not pretend to extract unsupported files.
          </p>
        </Modal>
      )}
      {note && (
        <Modal
          title={
            w.notes.some((n) => n.id === note.id) ? "Edit note" : "Save a note"
          }
          close={() => sn(null)}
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
          {note.excerpt && <blockquote>{note.excerpt}</blockquote>}
          <label>
            Your note
            <textarea
              className="note-editor"
              value={note.body}
              onChange={(e) => keepNote({ ...note, body: e.target.value })}
            />
          </label>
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
                sn(null);
              }}
            >
              Save note
            </button>
            <button
              onClick={() => {
                createCards(note);
                sn(null);
              }}
            >
              Create a card from this note
            </button>
            <button
              onClick={() =>
                download(
                  note.title + ".md",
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
                  open(note.sourceId, note.sourceRevision);
                  sr(note.sourceRevision || "");
                  sn(null);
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
                    sn(null);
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
