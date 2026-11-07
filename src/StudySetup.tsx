import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Volume2,
  Maximize,
  RotateCcw,
  Star,
  ChevronLeft,
  ChevronRight,
  Shuffle,
} from "lucide-react";
import {
  type Workspace,
  type Session,
  type Options,
  type Mode,
  defaults,
  id,
  type Attempt,
} from "./model";
import {
  filtered,
  createSession,
  attempt,
  matchAllowed,
  makeQuestion,
} from "./engine";
import { Rich, Empty } from "./ui";
export const modes: Mode[] = [
  "Flashcards",
  "Learn",
  "Test",
  "Write",
  "Spell",
  "Match",
];
export function StudySetup({
  w,
  setIds,
  mode,
  start,
  back,
}: {
  w: Workspace;
  setIds: string[];
  mode: Mode;
  start: (s: Session) => void;
  back: () => void;
}) {
  const [o, so] = useState<Options>({
    ...defaults,
    types: mode === "Learn" ? ["flash", "choice", "typed"] : defaults.types,
  });
  const [ids, si] = useState(setIds);
  const [voices, sv] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if ("speechSynthesis" in window) {
      const sync = () => sv(speechSynthesis.getVoices());
      sync();
      speechSynthesis.addEventListener("voiceschanged", sync);
      return () => speechSynthesis.removeEventListener("voiceschanged", sync);
    }
  }, []);
  const cards = filtered(w, ids, o);
  return (
    <div className="setup">
      <button className="quiet" onClick={back}>
        <ArrowLeft size={18} />
        Back to set
      </button>
      <span className="eyebrow">MAKE IT YOUR SESSION</span>
      <h1>{mode}</h1>
      <p className="muted">
        {mode === "Learn"
          ? "A mix of recall, recognition and production. Missed items return, and due cards come first."
          : mode === "Test"
            ? "Answer first. See the score and explanations when you submit."
            : mode === "Spell"
              ? "Listen to the answer, then type what you hear. Speech depends on your browser and installed voices."
              : "A little focused practice goes a long way."}
      </p>
      <div className="panel setup-grid">
        <label>
          Answer side
          <select
            value={o.direction}
            onChange={(e) =>
              so({ ...o, direction: e.target.value as Options["direction"] })
            }
          >
            <option value="term">See term → answer definition</option>
            <option value="definition">See definition → answer term</option>
          </select>
        </label>
        <label>
          Cards to include
          <select
            value={o.filter}
            onChange={(e) =>
              so({ ...o, filter: e.target.value as Options["filter"] })
            }
          >
            <option value="all">All cards</option>
            <option value="starred">Starred</option>
            <option value="missed">Previously missed</option>
            <option value="unmastered">Fewer than 3 correct in a row</option>
            <option value="due">Due for review</option>
          </select>
        </label>
        {mode !== "Flashcards" && mode !== "Match" && (
          <label>
            Session length
            <input
              type="number"
              min="1"
              max="1000"
              value={o.count}
              onChange={(e) =>
                so({
                  ...o,
                  count: Math.max(
                    1,
                    Math.min(1000, Number(e.target.value) || 1),
                  ),
                })
              }
            />
          </label>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={o.shuffle}
            onChange={(e) => so({ ...o, shuffle: e.target.checked })}
          />
          Shuffle cards
        </label>
        <details>
          <summary>Answer checking options</summary>
        <label className="check">
          <input
            type="checkbox"
            checked={o.strict}
            onChange={(e) => so({ ...o, strict: e.target.checked })}
          />
          Strict answers (exact characters)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={o.punctuation}
            disabled={o.strict}
            onChange={(e) => so({ ...o, punctuation: e.target.checked })}
          />
          Ignore ending sentence punctuation
        </label>
        </details>
        {(mode === "Test" || mode === "Learn") && (
          <fieldset>
            <legend>Question types</legend>
            {(mode === "Test"
              ? ["choice", "boolean", "typed", "matching"]
              : ["flash", "choice", "typed"]
            ).map((type) => (
              <label className="check" key={type}>
                <input
                  type="checkbox"
                  checked={o.types.includes(type as any)}
                  onChange={(e) =>
                    so({
                      ...o,
                      types: e.target.checked
                        ? [...o.types, type as any]
                        : o.types.filter((t) => t !== type),
                    })
                  }
                />
                {
                  (
                    {
                      choice: "Multiple choice",
                      typed: "Written answer",
                      boolean: "True / false",
                      matching: "Match to an answer",
                      flash: "Flashcards",
                    } as any
                  )[type]
                }
              </label>
            ))}
          </fieldset>
        )}
        {mode === "Test" && (
          <label>
            Timer in minutes (0 = no timer)
            <input
              type="number"
              min="0"
              max="180"
              value={o.timer}
              onChange={(e) =>
                so({
                  ...o,
                  timer: Math.max(
                    0,
                    Math.min(180, Number(e.target.value) || 0),
                  ),
                })
              }
            />
            <span className="muted small">
              Timers continue if you leave or close the app.
            </span>
          </label>
        )}
        {(mode === "Spell" || mode === "Flashcards") && (
          <>
            <label>
              Speech language
              <input
                value={o.lang}
                onChange={(e) => so({ ...o, lang: e.target.value })}
                placeholder="en-US / zh-CN"
              />
            </label>
            <label>
              Voice
              <select
                value={o.voice}
                onChange={(e) => so({ ...o, voice: e.target.value })}
              >
                <option value="">Browser default ({o.lang})</option>
                {voices.map((v) => (
                  <option value={v.voiceURI} key={v.voiceURI}>
                    {v.name} · {v.lang}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Playback speed
              <select
                value={o.speed}
                onChange={(e) => so({ ...o, speed: Number(e.target.value) })}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
            </label>
            {!voices.length && (
              <p className="warning">
                No speech voices are currently available. You can use Write for
                deterministic typed practice.
              </p>
            )}
          </>
        )}
      </div>
      <details className="panel">
        <summary>Combine sets without changing the originals</summary>
        {w.sets
          .filter((s) => !s.archived)
          .map((s) => (
            <label className="check" key={s.id}>
              <input
                type="checkbox"
                checked={ids.includes(s.id)}
                onChange={(e) =>
                  si(
                    e.target.checked
                      ? [...ids, s.id]
                      : ids.filter((x) => x !== s.id),
                  )
                }
              />
              {s.title}
            </label>
          ))}
      </details>
      <div className="row between">
        <p>
          {cards.length} eligible cards
          {mode === "Match" ? " · up to 8 pairs" : ""}.{" "}
          {cards.length < 3 &&
            "Small sets use written questions when distractors are unavailable."}
        </p>
        <button
          className="primary"
          disabled={
            !cards.length ||
            ((mode === "Learn" || mode === "Test") && !o.types.length)
          }
          onClick={() => {
            const s = createSession(w, ids, mode, o);
            if (mode === "Learn")
              s.questions = s.questions.map((q, i) =>
                makeQuestion(q.card, cards, o, o.types[i % o.types.length]),
              );
            start(s);
          }}
        >
          Start {mode.toLowerCase()}
        </button>
      </div>
    </div>
  );
}
