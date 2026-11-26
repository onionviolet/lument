import { useState } from "react";
import { ImagePlus } from "lucide-react";
import { newCard, type Card, type SetData } from "./model";
import { DiagramImage } from "./ui";
import { storeMedia } from "./db";
import { editCard } from "./card-demand";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

// Diagram labels for a set. Each label is a card: its definition image is the
// diagram, its hotspot is the marker, and its term is the name to recall.
// Content-addressed media means every label on one diagram shares one stored file.
export function DiagramEditor({
  set,
  put,
  notify,
  reveal,
}: {
  set: SetData;
  put: (patch: Partial<SetData> | ((latest: SetData) => Partial<SetData>)) => void;
  notify: (s: string) => void;
  // Show a card in the editor list (its page and position).
  reveal: (cardId: string) => void;
}) {
  const images = [...new Set(set.cards.filter((c) => c.hotspot && c.definitionImage).map((c) => c.definitionImage!))];
  const [chosen, setChosen] = useState<string | undefined>();
  const [open, setOpen] = useState(images.length > 0);
  const [moving, setMoving] = useState<string | undefined>();
  const image = chosen ?? images[0];
  const labels: Card[] = image ? set.cards.filter((c) => c.hotspot && c.definitionImage === image) : [];

  async function choose(f?: File) {
    if (!f) return;
    try {
      if (!IMAGE_TYPES.includes(f.type)) throw new Error("Use PNG, JPEG, GIF or WebP.");
      if (f.size > 10 * 1024 * 1024) throw new Error("Use an image under 10 MB.");
      setChosen(await storeMedia(f));
      setOpen(true);
    } catch (e) {
      notify((e as Error).message);
    }
  }

  function place(at: { x: number; y: number }) {
    if (!image) return;
    if (moving) {
      put((latest) => ({ cards: latest.cards.map((c) => (c.id === moving ? editCard(c, { hotspot: at }) : c)) }));
      setMoving(undefined);
      notify("Marker moved. Its review record starts again.");
      return;
    }
    const card: Card = { ...newCard(), definitionImage: image, hotspot: at };
    put((latest) => ({ cards: [...latest.cards, card] }));
    notify(`Label ${labels.length + 1} added as card ${set.cards.length + 1}. Type the name it should recall.`);
    reveal(card.id);
  }

  if (!open)
    return (
      <div className="diagram-editor row">
        <button onClick={() => setOpen(true)}>
          <ImagePlus size={16} /> Label a diagram
        </button>
      </div>
    );

  return (
    <section className="diagram-editor panel" aria-labelledby="diagram-editor-title">
      <div className="row between">
        <h2 id="diagram-editor-title">Diagram labels</h2>
        <div className="row">
          {images.length > 1 && (
            <select aria-label="Diagram" value={image} onChange={(e) => setChosen(e.target.value)}>
              {images.map((ref, i) => (
                <option key={ref} value={ref}>
                  Diagram {i + 1}
                </option>
              ))}
            </select>
          )}
          <label className="file">
            <ImagePlus size={16} /> {image ? "Use another diagram" : "Choose a diagram"}
            <input
              type="file"
              accept={IMAGE_TYPES.join(",")}
              onChange={(e) => {
                void choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>
      {image ? (
        <>
          <p className="muted small">
            {moving
              ? "Click the new place for the selected marker."
              : "Click the diagram to add a label there. Each label becomes a card that asks you to name the marked part."}
          </p>
          <DiagramImage
            value={image}
            alt="Diagram being labeled"
            markers={labels.map((c) => ({ ...c.hotspot!, label: c.term || "unnamed" }))}
            active={moving ? labels.findIndex((c) => c.id === moving) : undefined}
            place={place}
            select={(i) => reveal(labels[i].id)}
          />
          {!!labels.length && (
            <ol className="diagram-labels">
              {labels.map((c) => (
                <li key={c.id}>
                  <button className="quiet" onClick={() => reveal(c.id)}>
                    {c.term || <span className="muted">Unnamed label</span>}
                  </button>
                  <button
                    className="quiet small"
                    aria-pressed={moving === c.id}
                    onClick={() => setMoving(moving === c.id ? undefined : c.id)}
                  >
                    {moving === c.id ? "Cancel move" : "Move marker"}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </>
      ) : (
        <p className="muted">Choose an image, then click it to place each label.</p>
      )}
    </section>
  );
}
