import { learnProgress, type LearnProgress } from "./learn-progress";
import { useEffect, useMemo, useRef, useState } from "react";
import { askConfirm } from "./confirm";
import { useCountdown, useClock } from "./useCountdown";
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
  shuffled,
  lockedSetTest,
  ownsShortcutKeys,
  promptImage,
  answerImage,
} from "./engine";
import { Rich, Empty } from "./ui";
import { nextAction } from "./study-mode";
export const modes: Mode[] = [
  "Flashcards",
  "Learn",
  "Test",
  "Write",
  "Spell",
  "Match",
];
export default function Study({
  s,
  w,
  change,
  back,
  backLabel = "set",
  abandon,
  retry,
  reviewDue,
  dueCount = 0,
  today,
  source,
  star,
}: {
  s: Session;
  w: Workspace;
  change: (s: Session) => void;
  back: () => void;
  backLabel?: string;
  abandon: () => void;
  retry: (cards: string[]) => void;
  reviewDue?: () => void;
  dueCount?: number;
  today?: () => void;
  source: (id: string, revision?: string, page?: number) => void;
  star: (id: string) => void;
}) {
  const [auto, sa] = useState(false),
    [speechError, se] = useState("");
  const [voices, sv] = useState<SpeechSynthesisVoice[]>([]);
  const confirmed = useRef({ submitTest: () => {}, abandon });
  const begun = useRef(Date.now()),
    input = useRef<HTMLInputElement>(null),
    touch = useRef(0),
    submitRef = useRef<() => void>(() => {}),
    continueRef = useRef<HTMLButtonElement>(null),
    resultRef = useRef<HTMLDivElement>(null);
  const q = s.questions[s.index];
  const cardsById = useMemo(
    () => new Map(w.sets.flatMap((x) => x.cards).map((c) => [c.id, c])),
    [w.sets],
  );
  const a = q
    ? s.attempts.find((a) => a.id === s.responses[q.id + ":attempt"])
    : undefined;
  useEffect(() => {
    if ("speechSynthesis" in window) {
      const sync = () => sv(speechSynthesis.getVoices());
      sync();
      speechSynthesis.addEventListener("voiceschanged", sync);
      return () => {
        speechSynthesis.removeEventListener("voiceschanged", sync);
        speechSynthesis.cancel();
      };
    }
  }, []);
  useEffect(() => {
    begun.current = Date.now();
    input.current?.focus();
    se("");
  }, [s.index]);
  // Answering disables the focused control; hand focus to the feedback so keyboard users keep their place.
  useEffect(() => {
    if (a) continueRef.current?.focus();
  }, [a?.id]);
  useEffect(() => {
    if (s.done) resultRef.current?.focus();
  }, [s.done]);
  const record = (response: string) => {
    if (!q || a) return;
    const at = attempt(
      q,
      response,
      s.options,
      q.kind,
      Date.now() - begun.current,
    );
    change({
      ...s,
      attempts: [...s.attempts, at],
      responses: {
        ...s.responses,
        [q.id]: response,
        [q.id + ":attempt"]: at.id,
      },
      retryIds:
        at.correct === false || (at.correct === null && response === "learning")
          ? [...s.retryIds, q.card.id]
          : s.retryIds,
      flipped: q.kind === "flash" ? true : s.flipped,
    });
  };
  const next = () => {
    if (!q) return;
    if (s.index + 1 < s.questions.length)
      change({
        ...s,
        index: s.index + 1,
        flipped: false,
        hint: 0,
        feedback: undefined,
      });
    else if (s.mode === "Learn" || s.mode === "Write" || s.mode === "Spell") {
      if (
        (a?.correct === false && !a.override) ||
        (q.kind === "flash" && a?.response === "learning")
      ) {
        const added = makeQuestion(
          q.card,
          s.questions.map((q) => q.card),
          s.options,
          "typed",
        );
        change({
          ...s,
          questions: [...s.questions, added],
          index: s.index + 1,
          flipped: false,
          hint: 0,
        });
      } else change({ ...s, done: true, ended: Date.now() });
    } else change({ ...s, done: true, ended: Date.now() });
  };
  // Queue a miss once immediately after answering, not only when the last question is missed.
  const continuePractice = () => {
    if (!q) return;
    let questions = s.questions;
    if (
      (a?.correct === false && !a.override) ||
      (q.kind === "flash" && a?.response === "learning")
    )
      questions = [
        ...questions,
        makeQuestion(
          q.card,
          s.questions.map((q) => q.card),
          s.options,
          "typed",
        ),
      ];
    if (s.index + 1 < questions.length)
      change({
        ...s,
        questions,
        index: s.index + 1,
        flipped: false,
        hint: 0,
        feedback: undefined,
      });
    else change({ ...s, done: true, ended: Date.now() });
  };
  function speak(text: string) {
    if (!("speechSynthesis" in window) || !voices.length) {
      se(
        "Speech is unavailable. Choose Write practice or install a voice in your browser / operating system.",
      );
      return;
    }
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/[*`$#]/g, ""));
      u.lang = s.options.lang;
      u.rate = s.options.speed;
      u.voice = voices.find((v) => v.voiceURI === s.options.voice) || null;
      u.onerror = (e) => {
        if (e.error !== "interrupted" && e.error !== "canceled")
          se(
            "Speech could not play: " +
              e.error +
              ". Use Write practice if audio remains unavailable.",
          );
      };
      speechSynthesis.speak(u);
    } catch {
      se("Your browser could not start speech.");
    }
  }
  const submitTest = () => {
    const ats = s.questions.map((q) =>
      attempt(q, s.responses[q.id] || "", s.options, q.kind, 0),
    );
    change({
      ...s,
      attempts: ats,
      done: true,
      ended: Date.now(),
      retryIds: ats.filter((a) => a.correct === false).map((a) => a.cardId),
    });
  };
  submitRef.current = submitTest;
  // Clocks tick only while something on screen is timed.
  const remaining = useCountdown(
    !s.done && s.mode === "Test" && s.options.timer > 0
      ? s.started + s.options.timer * 60000
      : undefined,
    () => submitRef.current(),
  );
  const now = useClock(1000, !s.done && s.mode === "Match");
  // The timer reads the latest session so a self-report or shuffle made while it waits is kept.
  const latest = useRef({ s, change });
  latest.current = { s, change };
  useEffect(() => {
    if (!auto || s.done || s.mode !== "Flashcards" || !q) return;
    const t = setTimeout(() => {
      const { s, change } = latest.current;
      const q = s.questions[s.index];
      if (s.done || !q) return;
      if (!s.flipped) {
        change({ ...s, flipped: true });
        speak(q.expected);
      } else {
        if (s.index + 1 < s.questions.length)
          change({ ...s, index: s.index + 1, flipped: false });
        else sa(false);
      }
    }, 4000 / s.options.speed);
    return () => clearTimeout(t);
  }, [auto, s.index, s.flipped, s.done, s.attempts.length]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName || "") ||
        ((e.code === "Space" || /^[1-4]$/.test(e.key)) &&
          ownsShortcutKeys(target)) ||
        s.done ||
        s.mode === "Test" ||
        s.mode === "Match"
      )
        return;
      if (e.code === "Space" && q?.kind === "flash") {
        e.preventDefault();
        change({ ...s, flipped: !s.flipped });
      }
      if (e.key === "ArrowRight" && a) {
        e.preventDefault();
        (s.mode === "Flashcards" ? next : continuePractice)();
      }
      if (e.key === "ArrowLeft" && s.index > 0) {
        e.preventDefault();
        change({ ...s, index: s.index - 1, flipped: false, hint: 0 });
      }
      if (
        q?.kind === "choice" &&
        !a &&
        /^[1-4]$/.test(e.key) &&
        q.choices[Number(e.key) - 1]
      )
        record(q.choices[Number(e.key) - 1]);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const learn = s.mode === "Learn" && !s.done ? learnProgress(s, !!a) : undefined;
  const misses = s.attempts.filter((a) => a.correct === false && !a.override);
  const missedIds = [...new Set(misses.map((a) => a.cardId))];
  const suggestion = nextAction(missedIds.length, dueCount);
  const typed = s.attempts.filter((a) => a.correct !== null);
  const score = typed.length
    ? Math.round(
        (100 * typed.filter((a) => a.correct || a.override).length) /
          typed.length,
      )
    : null;
  const changed = useMemo(
    () =>
      s.questions.some(
        (q) => cardsById.get(q.card.id)?.revision !== q.card.revision,
      ),
    [s.questions, cardsById],
  );
  // Handlers that wait on a confirmation act on this render's session, not the one they closed over.
  confirmed.current = { submitTest, abandon };
  return (
    <div className="study-workspace">
      <header className="study-top workspace-toolbar">
        <div className="workspace-context">
          <h1 className="study-title">{s.title}</h1>
          <p className="workspace-detail">{s.mode}</p>
        </div>
        <div className="workspace-toolbar-actions">
          {lockedSetTest(s) ? (
            <button
              className="quiet"
              onClick={async () => {
                if (
                  await askConfirm(
                    "Leave this test without submitting? Your draft answers are discarded and nothing is recorded.",
                    { title: "Leave test", confirmLabel: "Leave test", danger: true },
                  )
                )
                  confirmed.current.abandon();
              }}
            >
              <ArrowLeft size={18} />
              Leave test
            </button>
          ) : (
            <button className="quiet" onClick={back}>
              <ArrowLeft size={18} />
              Back to {backLabel}
            </button>
          )}
          {remaining !== undefined && (
            <span role="timer">{remaining}s remaining</span>
          )}
          <button
            aria-label="Fullscreen study"
            onClick={() => {
              if (document.fullscreenElement)
                document
                  .exitFullscreen()
                  .catch(() => se("Fullscreen is unavailable."));
              else
                document.documentElement
                  .requestFullscreen?.()
                  .catch(() => se("Fullscreen is unavailable."));
            }}
          >
            <Maximize size={17} />
          </button>
        </div>
      </header>
      {changed && (
        <p className="warning">
          A source card changed or was removed. This session uses its saved
          wording; its results stay with that card revision.
        </p>
      )}
      {speechError && (
        <p role="alert" className="warning">
          {speechError}
        </p>
      )}
      {s.done ? (
        <>
          <div className="result-hero panel" ref={resultRef} tabIndex={-1}>
            <span className="eyebrow">Session saved</span>
            <h1>
              {s.mode === "Match"
                ? "All pairs matched"
                : score === null
                  ? "Session complete"
                  : `${score}% correct`}
            </h1>
            <p>
              {typed.length} checked responses ·{" "}
              {
                s.attempts.filter(
                  (a) => a.correct === null && a.response === "known",
                ).length
              }{" "}
              self-reported known · {misses.length} unsettled misses
            </p>
            <p className="muted">
              Self-reported knowledge is separate from checked answers. Correct
              retrieval schedules 1, then 3, then twice as many days; answers
              before a card is due don't stretch the gap. A miss returns in 10
              minutes.
            </p>
            <div className="row center">
              {suggestion.kind === "missed" && (
                <button
                  className="primary"
                  onClick={() => retry(missedIds)}
                >
                  Practice {suggestion.count} missed
                </button>
              )}
              {suggestion.kind === "due" && reviewDue && (
                <button className="primary" onClick={reviewDue}>
                  Review {suggestion.count} due
                </button>
              )}
              {suggestion.kind === "today" && today && backLabel !== "Today" && (
                <button className="primary" onClick={today}>
                  Back to Today
                </button>
              )}
              <button onClick={back}>Return to {backLabel}</button>
              <button onClick={() => retry([])}>
                <RotateCcw size={16} />
                Start again
              </button>
              {s.mode === "Test" && (
                <button onClick={() => window.print()}>Print results</button>
              )}
            </div>
            {s.mode === "Match" && (
              <p>
                Completed in {Math.round(((s.ended || now) - s.started) / 1000)}{" "}
                seconds. Best:{" "}
                {Math.round(
                  Math.min(
                    ...w.sessions
                      .filter(
                        (x) =>
                          x.mode === "Match" && x.done && x.title === s.title,
                      )
                      .map((x) => (x.ended || x.started) - x.started),
                  ) / 1000,
                )}{" "}
                seconds.
              </p>
            )}
          </div>
          <div className="result-list">
            {s.attempts.map((at) => (
              <article className="panel" key={at.id}>
                <div className="row between">
                  <b>
                    {at.correct === null
                      ? "Self report"
                      : at.override
                        ? "Manually accepted"
                        : at.correct
                          ? "Correct"
                          : "Needs review"}
                  </b>
                  <span className="muted small">
                    {new Date(at.time).toLocaleString()}
                  </span>
                </div>
                <Rich text={at.prompt} />
                <p>
                  Your response: <strong>{at.response || "(blank)"}</strong>
                </p>
                {at.correct !== null && (
                  <Rich text={"Expected: " + at.expected} />
                )}
                {s.questions.find((q) => q.card.id === at.cardId)?.card
                  .explanation && (
                  <div className="teach-callout">
                    <span className="teach-label">Teach</span>
                    <Rich
                      text={
                        s.questions.find((q) => q.card.id === at.cardId)?.card
                          .explanation || ""
                      }
                    />
                  </div>
                )}
                {at.correct === false && !at.override && (
                  <button
                    onClick={() =>
                      change({
                        ...s,
                        attempts: s.attempts.map((x) =>
                          x.id === at.id ? { ...x, override: true } : x,
                        ),
                      })
                    }
                  >
                    I was correct · preserve response, correct mark
                  </button>
                )}
                {at.sourceId && (
                  <button
                    className="quiet"
                    onClick={() => {
                      const card = s.questions.find(
                        (q) => q.card.id === at.cardId,
                      )?.card;
                      source(
                        at.sourceId!,
                        card?.sourceRevision,
                        card?.sourcePage,
                      );
                    }}
                  >
                    Return to source
                  </button>
                )}
              </article>
            ))}
          </div>
        </>
      ) : s.mode === "Match" ? (
        <>
          <div className="row between">
            <p>
              {s.matched.length / 2} / {s.questions.length} pairs
            </p>
            <span role="timer">
              {Math.floor((now - s.started) / 1000)}s · timer continues while
              away
            </span>
          </div>
          <p className="muted">
            Choose one prompt and one answer. Equivalent duplicates are accepted
            when the remaining pairs stay solvable.
          </p>
          <div
            role="status"
            className={
              s.feedback?.startsWith("Correct") ? "feedback good" : "feedback"
            }
          >
            {s.feedback || "Find a pair."}
          </div>
          <div className="match-grid">
            {s.matchOrder.map((tile) => {
              const q = s.questions.find((q) => q.id === tile.slice(0, -2))!;
              const isPrompt = tile.endsWith(":p");
              return (
                <button
                  key={tile}
                  disabled={s.matched.includes(tile)}
                  className={
                    "match-tile " +
                    (s.matchSelected === tile ? "selected " : "") +
                    (s.matched.includes(tile) ? "matched" : "")
                  }
                  aria-pressed={s.matchSelected === tile}
                  onClick={() => {
                    if (
                      !s.matchSelected ||
                      s.matchSelected === tile ||
                      s.matchSelected.endsWith(":p") === isPrompt
                    ) {
                      change({
                        ...s,
                        matchSelected:
                          s.matchSelected === tile ? undefined : tile,
                        feedback: undefined,
                      });
                      return;
                    }
                    const ok = matchAllowed(s, s.matchSelected, tile);
                    const matched = ok
                      ? [...s.matched, s.matchSelected, tile]
                      : s.matched;
                    const question = s.questions.find(
                      (q) =>
                        q.id ===
                        (isPrompt ? tile : s.matchSelected!).slice(0, -2),
                    )!;
                    const at = attempt(
                      question,
                      ok ? question.expected : q.expected,
                      s.options,
                      "matching",
                      Date.now() - begun.current,
                    );
                    at.correct = ok;
                    begun.current = Date.now();
                    change({
                      ...s,
                      matched,
                      matchSelected: undefined,
                      feedback: ok
                        ? "Correct pair."
                        : "That pair does not fit. Try again.",
                      attempts: [...s.attempts, at],
                      done: matched.length === s.matchOrder.length,
                      ended:
                        matched.length === s.matchOrder.length
                          ? Date.now()
                          : undefined,
                    });
                  }}
                >
                  <span className="eyebrow">
                    {isPrompt ? "Prompt" : "Answer"}
                  </span>
                  <Rich
                    text={isPrompt ? q.prompt : q.expected}
                    image={isPrompt ? promptImage(q.card, s.options) : answerImage(q.card, s.options)}
                    hotspot={isPrompt ? q.card.hotspot : undefined}
                  />
                </button>
              );
            })}
          </div>
        </>
      ) : s.mode === "Test" ? (
        <>
          <p className="muted">
            {Object.keys(s.responses).length} / {s.questions.length} answered.
            Feedback appears after submission.
          </p>
          {s.questions.map((q, i) => (
            <article className="panel test-question" key={q.id}>
              <span className="eyebrow">
                Question {i + 1} ·{" "}
                {q.kind === "matching"
                  ? "match to an answer"
                  : q.kind}
              </span>
              <Rich
                text={q.prompt}
                image={promptImage(q.card, s.options)}
                hotspot={q.card.hotspot}
              />
              {q.kind === "boolean" && (
                <>
                  <p>Does this answer fit?</p>
                  <Rich text={q.statement || ""} />
                </>
              )}
              {q.kind === "choice" || q.kind === "boolean" ? (
                <div className="choices">
                  {(q.kind === "boolean" ? ["true", "false"] : q.choices).map(
                    (v) => (
                      <label
                        className={
                          "choice " +
                          (s.responses[q.id] === v ? "selected" : "")
                        }
                        key={v}
                      >
                        <input
                          type="radio"
                          name={q.id}
                          checked={s.responses[q.id] === v}
                          onChange={() =>
                            change({
                              ...s,
                              responses: { ...s.responses, [q.id]: v },
                            })
                          }
                        />
                        <Rich text={v} />
                      </label>
                    ),
                  )}
                </div>
              ) : q.kind === "matching" ? (
                <label>
                  Choose the matching answer
                  <select
                    aria-label={`Answer ${i + 1}`}
                    value={s.responses[q.id] || ""}
                    onChange={(e) =>
                      change({
                        ...s,
                        responses: { ...s.responses, [q.id]: e.target.value },
                      })
                    }
                  >
                    <option value="">Choose…</option>
                    {q.choices.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label>
                  Your answer
                  <input
                    aria-label={`Answer ${i + 1}`}
                    value={s.responses[q.id] || ""}
                    onChange={(e) =>
                      change({
                        ...s,
                        responses: { ...s.responses, [q.id]: e.target.value },
                      })
                    }
                  />
                </label>
              )}
            </article>
          ))}
          <button
            className="primary"
            onClick={async () => {
              if (
                s.questions.some((q) => !s.responses[q.id]) &&
                !(await askConfirm(
                  "Submit with unanswered questions? They will be marked incorrect.",
                  { title: "Submit test", confirmLabel: "Submit anyway" },
                ))
              )
                return;
              // The session may have changed while the dialog was open.
              confirmed.current.submitTest();
            }}
          >
            Submit test
          </button>
        </>
      ) : q ? (
        <>
          <div className="row between">
            <span>
              {learn && learn.rounds > 1 && <>Round {learn.round} of {learn.rounds} · </>}
              {s.index + 1} / {s.questions.length}
            </span>
            <button
              className="quiet"
              aria-label={cardsById.get(q.card.id)?.starred ? "Unstar this card" : "Star this card"}
              aria-pressed={!!cardsById.get(q.card.id)?.starred}
              onClick={() => star(q.card.id)}
            >
              <Star
                size={17}
                fill={
                  cardsById.get(q.card.id)?.starred ? "currentColor" : "none"
                }
              />
              {cardsById.get(q.card.id)?.starred ? "Starred" : "Star"}
            </button>
          </div>
          {/* Learn shows where its cards stand; other modes show position. */}
          {learn ? (
            <LearnMeter progress={learn} />
          ) : (
            <div className="progress-track">
              <span
                style={{ width: `${(s.index / s.questions.length) * 100}%` }}
              />
            </div>
          )}
          {q.kind === "flash" ? (
            <>
              <button
                className="flashcard"
                onClick={() => change({ ...s, flipped: !s.flipped })}
                onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
                onTouchEnd={(e) => {
                  const d = e.changedTouches[0].clientX - touch.current;
                  if (Math.abs(d) > 70) {
                    if (d < 0 && a) next();
                    else if (d > 0 && s.index > 0)
                      change({ ...s, index: s.index - 1, flipped: false });
                  }
                }}
                aria-label={
                  "Flashcard " +
                  (s.flipped ? "answer" : "prompt") +
                  ". Click or press Space to flip."
                }
              >
                <span className="eyebrow">
                  {s.flipped ? "Answer" : "Prompt"}
                </span>
                <Rich
                  text={s.flipped ? q.expected : q.prompt}
                  image={s.flipped ? answerImage(q.card, s.options) : promptImage(q.card, s.options)}
                  hotspot={s.flipped ? undefined : q.card.hotspot}
                />
                <span className="flip-hint">Click or press Space to flip</span>
              </button>
              <div className="row center flash-tools">
                <button
                  aria-label="Previous card"
                  disabled={s.index === 0}
                  onClick={() =>
                    change({
                      ...s,
                      index: s.index - 1,
                      flipped: false,
                      hint: 0,
                    })
                  }
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  onClick={() => speak(s.flipped ? q.expected : q.prompt)}
                >
                  <Volume2 size={18} />
                  Listen
                </button>
                <button aria-pressed={auto} onClick={() => sa(!auto)}>
                  {auto ? "Pause autoplay" : "Autoplay"}
                </button>
                <button
                  disabled={!!a}
                  onClick={() => {
                    const questions = [...s.questions];
                    const tail = shuffled(questions.slice(s.index + 1));
                    questions.splice(s.index + 1, tail.length, ...tail);
                    change({ ...s, questions });
                  }}
                >
                  <Shuffle size={16} />
                  Shuffle remaining
                </button>
              </div>
              <div className="row center">
                <button disabled={!!a} onClick={() => record("learning")}>
                  Still learning
                </button>
                <button
                  disabled={!!a}
                  className="primary"
                  onClick={() => record("known")}
                >
                  I know this
                </button>
              </div>
              {a && (
                <div className="feedback">
                  <p>
                    Saved as self-reported{" "}
                    {a.response === "known" ? "known" : "still learning"}. This
                    does not count as a correct typed response.
                  </p>
                  <button
                    className="primary"
                    ref={continueRef}
                    onClick={s.mode === "Flashcards" ? next : continuePractice}
                  >
                    Continue <ChevronRight size={18} />
                  </button>
                </div>
              )}
            </>
          ) : (
            <article className="panel practice-card">
              <span className="eyebrow">
                {s.mode === "Spell"
                  ? "Listen and write"
                  : q.kind === "choice"
                    ? "Choose the answer"
                    : "Type the answer"}
              </span>
              {s.mode === "Spell" ? (
                <>
                  <button
                    className="listen-button"
                    onClick={() => speak(q.expected)}
                  >
                    <Volume2 size={32} />
                    Play dictation
                  </button>
                  <p className="muted">
                    Type the answer you hear. {s.options.lang}
                  </p>
                </>
              ) : (
                <Rich
                  text={q.prompt}
                  image={promptImage(q.card, s.options)}
                  hotspot={q.card.hotspot}
                />
              )}
              {q.kind === "choice" ? (
                <div className="choices">
                  {q.choices.map((v, i) => (
                    <button
                      className="choice"
                      key={v}
                      disabled={!!a}
                      onClick={() => record(v)}
                    >
                      <span>{i + 1}</span>
                      <Rich text={v} />
                    </button>
                  ))}
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    record(s.responses[q.id] || "");
                  }}
                >
                  <label>
                    Your answer
                    <input
                      ref={input}
                      autoComplete="off"
                      disabled={!!a}
                      value={s.responses[q.id] || ""}
                      onChange={(e) =>
                        change({
                          ...s,
                          responses: { ...s.responses, [q.id]: e.target.value },
                        })
                      }
                    />
                  </label>
                  <div className="row">
                    <button className="primary" disabled={!!a}>
                      Check answer
                    </button>
                    <button
                      type="button"
                      disabled={!!a}
                      onClick={() => change({ ...s, hint: s.hint + 1 })}
                    >
                      Hint
                    </button>
                  </div>
                </form>
              )}
              {s.hint > 0 && !a && (
                <p className="hint">
                  {q.expected.slice(
                    0,
                    Math.min(
                      q.expected.length,
                      s.hint * Math.max(1, Math.ceil(q.expected.length / 4)),
                    ),
                  )}
                  {s.hint < 4 ? "…" : ""} · {q.expected.length} characters.
                  Reveals are help, not evidence of independent recall.
                </p>
              )}
              {a && (
                <div
                  className={
                    "feedback " + (a.correct || a.override ? "good" : "wrong")
                  }
                  role="status"
                >
                  <h3>
                    {a.override
                      ? "Manually accepted"
                      : a.correct
                        ? "That’s correct."
                        : "Try this again."}
                  </h3>
                  {!a.correct && !a.override && (
                    <>
                      <p>
                        Compare your response with the expected wording.
                        Alternate answers are accepted; flexible checking
                        changes case, spacing and ending sentence punctuation
                        only.
                      </p>
                      <Rich text={"Expected: " + q.expected} />
                      {q.card.explanation && (
                        <div className="teach-callout">
                          <span className="teach-label">Teach</span>
                          <Rich text={q.card.explanation} />
                        </div>
                      )}
                      <button
                        onClick={() =>
                          change({
                            ...s,
                            attempts: s.attempts.map((x) =>
                              x.id === a.id ? { ...x, override: true } : x,
                            ),
                          })
                        }
                      >
                        I was correct
                      </button>
                    </>
                  )}
                  <button
                    className="primary"
                    ref={continueRef}
                    onClick={continuePractice}
                  >
                    {a.correct || a.override
                      ? "Continue"
                      : "Continue · this card will return"}
                  </button>
                </div>
              )}
            </article>
          )}
          {q.card.sourceId && (
            <button
              className="quiet"
              onClick={() =>
                source(
                  q.card.sourceId!,
                  q.card.sourceRevision,
                  q.card.sourcePage,
                )
              }
            >
              Return to source
              {q.card.sourcePage ? ` · page ${q.card.sourcePage}` : ""}
            </button>
          )}
          <p className="muted small center">
            {s.options.strict
              ? "Exact answer checking"
              : "Flexible: case and spacing normalized" +
                (s.options.punctuation
                  ? ", ending sentence punctuation ignored"
                  : ", punctuation preserved")}{" "}
            · Space to flip · → to continue
          </p>
        </>
      ) : (
        <Empty title="No cards in this session">
          <button onClick={back}>Return to {backLabel}</button>
        </Empty>
      )}
    </div>
  );
}

const learnStates = [
  ["mastered", "Mastered"],
  ["familiar", "Familiar"],
  ["learning", "Still learning"],
  ["new", "Not seen"],
] as const;

// Where this Learn session's cards stand, and a short note when a round ends.
function LearnMeter({ progress }: { progress: LearnProgress }) {
  const { counts, total } = progress;
  return (
    <div className="learn-meter">
      <div className="learn-bar" role="img" aria-label={learnStates.map(([k, label]) => `${counts[k]} ${label.toLowerCase()}`).join(", ")}>
        {learnStates.map(([k]) =>
          counts[k] ? <span key={k} data-state={k} style={{ flexGrow: counts[k] }} /> : null,
        )}
      </div>
      <p className="muted small learn-counts">
        {learnStates.filter(([k]) => counts[k]).map(([k, label]) => `${counts[k]} ${label.toLowerCase()}`).join(" · ")}
        {" "}of {total} {total === 1 ? "card" : "cards"}
      </p>
      {progress.roundEnd && (
        <p className="learn-round-end" role="status">
          Round {progress.round} done. {counts.mastered} of {total} mastered so far.
        </p>
      )}
    </div>
  );
}
