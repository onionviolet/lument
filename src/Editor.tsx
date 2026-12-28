import { jumpTo } from "./frame/scroll";
import { studyableCard, untouchedCard } from "./engine";
import { useRef, useState } from "react";
import {
  Plus,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Star,
  ArrowLeft,
  ImagePlus,
} from "lucide-react";
import { newCard, id, type SetData, type Workspace, type Card } from "./model";
import { Rich, Modal, MediaImage } from "./ui";
import { storeMedia } from "./db";
import { cardPicture } from "./library-actions";
import { storeFor, storing } from "./slow-jobs";
import { inlineMedia, withoutLost } from "./backup";
import { importCards, csv, importPreviewNote, IMPORT_PREVIEW_LIMIT } from "./imports";
import { backup, download, setExport } from "./storage";
import { editCard } from "./card-demand";
import { DiagramEditor } from "./DiagramEditor";
import { askConfirm } from "./confirm";
export function Importer({
  add,
  close,
}: {
  add: (cards: Card[]) => number | undefined | void;
  close: () => void;
}) {
  const [text, setText] = useState(""),
    [separator, setSeparator] = useState("\t"),
    [header, setHeader] = useState(false),
    [cards, setCards] = useState<Card[]>([]),
    [error, setError] = useState(""),
    asking = useRef(false);
  // Esc, the backdrop and the close button all land here, so a long paste is not lost to a stray click.
  const dismiss = async () => {
    if (asking.current) return;
    if (text.trim()) {
      asking.current = true;
      const discard = await askConfirm(
        "You have pasted text that has not been added. Close and discard it?",
        { title: "Discard this import?", confirmLabel: "Discard text", danger: true },
      );
      asking.current = false;
      if (!discard) return;
    }
    close();
  };
  return (
    <Modal title="Import cards" close={() => void dismiss()}>
      <p>
        Paste two columns, or open CSV / TSV. Quoted separators and multiline
        fields are supported. Review before adding.
      </p>
      <label className="file">
        Open CSV / TSV
        <input
          type="file"
          accept=".csv,.tsv,.txt"
          onChange={async (e) => {
            const input = e.target,
              f = input.files?.[0];
            if (!f) return;
            try {
              const read = await f.text();
              setText(read);
              setSeparator(f.name.endsWith(".csv") ? "," : "\t");
              setCards([]);
              setError("");
            } catch (err) {
              setError(
                `Could not read ${f.name}: ${(err as Error).message || "the file could not be opened"}. Your pasted text is unchanged; try the file again or paste its rows.`,
              );
            }
            input.value = "";
          }}
        />
      </label>
      <div className="row">
        <label>
          Separator
          <select
            aria-label="Separator"
            value={separator}
            onChange={(e) => {
              setSeparator(e.target.value);
              setCards([]);
            }}
          >
            <option value={"\t"}>Tab</option>
            <option value=",">Comma</option>
            <option value=";">Semicolon</option>
            <option value=" | ">Spaced pipe |</option>
          </select>
        </label>
        <label>
          Custom separator
          <input
            value={separator}
            onChange={(e) => {
              setSeparator(e.target.value);
              setCards([]);
            }}
          />
        </label>
      </div>
      <textarea
        aria-label="Import text"
        className="import-text"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setCards([]);
        }}
        placeholder={"Term\tDefinition\n你好\tHello"}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={header}
          onChange={(e) => {
            setHeader(e.target.checked);
            setCards([]);
          }}
        />
        First row is a header
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button
        onClick={() => {
          try {
            setCards(importCards(text, separator, header));
            setError("");
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        Preview import
      </button>
      {cards.length > 0 && (
        <>
          <p>
            {cards.length} cards ready. Edit the text above to fix formatting.
          </p>
          {importPreviewNote(cards.length) && (
            <p className="muted small">{importPreviewNote(cards.length)}</p>
          )}
          <div className="preview-list">
            {cards.slice(0, IMPORT_PREVIEW_LIMIT).map((c, i) => (
              <div key={c.id}>
                <b>
                  {i + 1}. {c.term}
                </b>
                <span>{c.definition}</span>
              </div>
            ))}
          </div>
          <button
            className="primary"
            onClick={() => {
              if (add(cards) !== undefined) close();
            }}
          >
            Add {cards.length} cards
          </button>
        </>
      )}
    </Modal>
  );
}
export default function Editor({
  set,
  w,
  updateLatest,
  back,
  study,
  notify,
}: {
  set: SetData;
  w: Workspace;
  // Includes queued learner and background edits, even after an async wait.
  /** Gives back its Undo step. */
  updateLatest: (setId: string, fn: (s: SetData) => SetData, separateUndo?: boolean, now?: boolean) => number | undefined | void;
  back: () => void;
  study: () => void;
  notify: (s: string, undoes?: number, promise?: string) => void;
}) {
  const [importing, setImporting] = useState(false),
    [preview, setPreview] = useState(false),
    [page, setPage] = useState(0);
  const put = (patch: Partial<SetData> | ((latest: SetData) => Partial<SetData>)) =>
    updateLatest(set.id, (latest) => ({ ...latest, ...(typeof patch === "function" ? patch(latest) : patch), updated: Math.max(Date.now(), latest.updated + 1) }));
  const change = (c: Card, patch: Partial<Card>) =>
    put((latest) => ({
      cards: latest.cards.map((x) => (x.id === c.id ? editCard(x, patch) : x)),
    }));
  const move = (cardId: string, delta: number) => put((latest) => {
    const index = latest.cards.findIndex((card) => card.id === cardId);
    if (index < 0 || index + delta < 0 || index + delta >= latest.cards.length) return {};
    const cards = [...latest.cards];
    [cards[index], cards[index + delta]] = [cards[index + delta], cards[index]];
    return { cards };
  });
  async function image(
    c: Card,
    side: "termImage" | "definitionImage",
    f?: File,
  ) {
    if (!f) return;
    try {
      if (
        !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(f.type)
      )
        throw new Error("Use PNG, JPEG, GIF or WebP.");
      if (f.size > 10 * 1024 * 1024)
        throw new Error("Use an image under 10 MB.");
      await storeFor(cardPicture(set.id, c.id, side), () => storeMedia(f), (ref) =>
        updateLatest(set.id, (latest) => ({ ...latest, cards: latest.cards.map((x) => (x.id === c.id ? editCard(x, { [side]: ref }) : x)), updated: Math.max(Date.now(), latest.updated + 1) }), true, true));
    } catch (e) {
      notify((e as Error).message);
    }
  }
  return (
    <>
      <div className="page-top row between">
        <button className="quiet" onClick={back}>
          <ArrowLeft size={18} />
          Back to set
        </button>
        <div className="row">
          <button onClick={() => setImporting(true)}>Import</button>
          <button
            onClick={() =>
              download(set.title + ".csv", csv(set.cards), "text/csv")
            }
          >
            Export CSV
          </button>
          <button
            onClick={async () => {
              // A single set stays a small, self-contained v1 JSON file with inline media.
              const { w: x, lost } = withoutLost(await inlineMedia(setExport(w, set)));
              download(set.title + ".json", JSON.stringify(backup(x), null, 2));
              if (lost) notify(`Set exported without ${lost === 1 ? "one file that" : `${lost} files that`} could not be read.`);
            }}
          >
            Export JSON
          </button>
          <button className="primary" disabled={!set.cards.some(studyableCard)} onClick={study}>
            Study set
          </button>
        </div>
      </div>
      <div className="editor-heading">
        <span className="eyebrow">SET EDITOR · {set.cards.length} CARDS</span>
        <label>
          Title
          <input
            className="title-input"
            value={set.title}
            onChange={(e) => put({ title: e.target.value })}
          />
        </label>
        <label>
          Description
          <textarea
            value={set.description}
            onChange={(e) => put({ description: e.target.value })}
            placeholder="What are you learning?"
          />
        </label>
        <div className="row between">
          <label>
            Folder
            <select
              value={set.folderId || ""}
              onChange={(e) => put({ folderId: e.target.value || undefined })}
            >
              <option value="">No folder</option>
              {w.folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={preview}
              onChange={(e) => setPreview(e.target.checked)}
            />
            Preview Markdown, math and code
          </label>
        </div>
        <p className="muted">
          Use **bold**, fenced code blocks, and $math$. Changing prompts,
          answers, accepted alternatives or images starts a new review record.
          Notes, tags, explanations and source edits keep the schedule. Previous
          answers and active sessions keep their original wording.
        </p>
      </div>
      <DiagramEditor
        set={set}
        put={put}
        notify={notify}
        reveal={(cardId) => {
          const index = set.cards.findIndex((c) => c.id === cardId);
          // A new label is not in this render's set yet; it lands at the end.
          const at = index < 0 ? set.cards.length : index;
          setPage(Math.floor(at / 30));
          requestAnimationFrame(() => {
            const el = document.getElementById("edit-card-" + cardId);
            jumpTo(el, "center");
            el?.querySelector("textarea")?.focus({ preventScroll: true });
          });
        }}
      />
      <div className="card-editors">
        {set.cards.slice(page * 30, (page + 1) * 30).map((c, j) => {
          const i = page * 30 + j;
          return (
            <article className="edit-card" key={c.id} id={"edit-card-" + c.id}>
              <div className="row between edit-toolbar">
                <span>
                  {i + 1} · {c.authorship || "learner"}
                  {c.noteId ? " · from a saved note" : ""}
                </span>
                <div className="row">
                  <button
                    aria-label={`Star card ${i + 1}`}
                    aria-pressed={c.starred}
                    onClick={() =>
                      put((latest) => ({
                        cards: latest.cards.map((x) =>
                          x.id === c.id ? { ...x, starred: !x.starred } : x,
                        ),
                      }))
                    }
                  >
                    <Star
                      size={16}
                      fill={c.starred ? "currentColor" : "none"}
                    />
                  </button>
                  <button
                    aria-label={`Move card ${i + 1} up`}
                    disabled={i === 0}
                    onClick={() => move(c.id, -1)}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    aria-label={`Move card ${i + 1} down`}
                    disabled={i === set.cards.length - 1}
                    onClick={() => move(c.id, 1)}
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                    aria-label={`Duplicate card ${i + 1}`}
                    onClick={() => {
                      const copyId = id();
                      put((latest) => {
                        const at = latest.cards.findIndex((card) => card.id === c.id);
                        if (at < 0) return {};
                        const cards = [...latest.cards];
                        cards.splice(at + 1, 0, { ...structuredClone(cards[at]), id: copyId, revision: 1 });
                        return { cards };
                      });
                    }}
                  >
                    <Copy size={16} />
                  </button>
                  <button
                    aria-label={`Delete card ${i + 1}`}
                    onClick={async () => {
                      if (
                        await askConfirm(
                          "Delete this card? Past responses will be kept.",
                          { title: "Delete card", confirmLabel: "Delete card", danger: true },
                        )
                      ) {
                        const step = updateLatest(set.id, (latest) => ({
                          ...latest,
                          cards: latest.cards.filter((x) => x.id !== c.id),
                          updated: Math.max(Date.now(), latest.updated + 1),
                        }), true);
                        if (step !== undefined) notify("Card deleted.", step || undefined, "Undo in the save bar restores it until your next edit.");
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
              <div className="edit-sides">
                {(["term", "definition"] as const).map((side) => (
                  <div key={side}>
                    <label>
                      {c.hotspot
                        ? side === "term"
                          ? "Label to name"
                          : "Hint shown with the diagram (optional)"
                        : side === "term"
                          ? "Term / prompt"
                          : "Definition / answer"}
                      <textarea
                        aria-label={`${side} ${i + 1}`}
                        value={c[side]}
                        onChange={(e) => change(c, { [side]: e.target.value })}
                      />
                    </label>
                    {preview && (
                      <Rich
                        text={c[side]}
                        image={c[(side + "Image") as "termImage"]}
                      />
                    )}
                    <label className="file small">
                      <ImagePlus size={16} />
                      {c[(side + "Image") as "termImage"]
                        ? "Replace image"
                        : "Add image"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        onChange={(e) =>
                          image(
                            c,
                            (side + "Image") as "termImage" | "definitionImage",
                            e.target.files?.[0],
                          )
                        }
                      />
                    </label>
                    {c[(side + "Image") as "termImage"] && (
                      <>
                        <MediaImage
                          className="editor-thumb"
                          value={c[(side + "Image") as "termImage"]!}
                          alt={`${side} attachment`}
                        />
                        <button
                          className="quiet small"
                          onClick={() =>
                            // A diagram label without its diagram is no longer a label.
                            change(c, side === "definition" ? { definitionImage: undefined, hotspot: undefined } : { termImage: undefined })
                          }
                        >
                          Remove image
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
              <details>
                <summary>Accepted answers, explanations and notes</summary>
                <div className="edit-sides">
                  <label>
                    Alternate answers (one per line, definition side)
                    <textarea
                      value={c.alternatives.join("\n")}
                      onChange={(e) =>
                        change(c, { alternatives: e.target.value.split("\n") })
                      }
                    />
                  </label>
                  <label>
                    Explanation
                    <textarea
                      value={c.explanation}
                      onChange={(e) =>
                        change(c, { explanation: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Personal notes
                    <textarea
                      value={c.notes}
                      onChange={(e) => change(c, { notes: e.target.value })}
                    />
                  </label>
                  <label>
                    Tags
                    <input
                      value={c.tags}
                      onChange={(e) => change(c, { tags: e.target.value })}
                    />
                  </label>
                  <label>
                    Source
                    <select
                      value={c.sourceId || ""}
                      onChange={(e) => {
                        const source = w.sources.find((s) => s.id === e.target.value);
                        change(c, { sourceId: source?.id, sourceRevision: source?.current, sourcePage: undefined });
                      }}
                    >
                      <option value="">No source</option>
                      {w.sources.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {c.sourceId && w.sources.some((s) => s.id === c.sourceId && s.current !== c.sourceRevision) && (
                    <button type="button" onClick={() => change(c, { sourceRevision: w.sources.find((s) => s.id === c.sourceId)!.current, sourcePage: undefined })}>
                      Bind card to current source revision
                    </button>
                  )}
                </div>
              </details>
            </article>
          );
        })}
      </div>
      {set.cards.length > 30 && (
        <div className="row">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            Previous 30
          </button>
          <span>
            Page {page + 1} / {Math.ceil(set.cards.length / 30)}
          </span>
          <button
            disabled={(page + 1) * 30 >= set.cards.length}
            onClick={() => setPage((p) => p + 1)}
          >
            Next 30
          </button>
        </div>
      )}
      <button
        className="add-card"
        onClick={() => {
          const card = newCard();
          put((latest) => ({ cards: [...latest.cards, card] }));
          setPage(Math.floor(set.cards.length / 30));
        }}
      >
        <Plus size={20} />
        Add a card
      </button>
      {importing && (
        <Importer
          close={() => setImporting(false)}
          add={(cards) =>
            put((latest) => ({
              cards: [
                // A card still waiting for its picture isn't empty.
                ...latest.cards.filter((c) => !untouchedCard(c) || storing(`card/${set.id}/${c.id}/`)),
                ...cards,
              ],
            }))
          }
        />
      )}
    </>
  );
}
