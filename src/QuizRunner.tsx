import { FORMATS, MARKED, UNIT_CONVERSION, blankLabel, compatibleUnits, displayOptions, hotspotRegion, matrixSize } from "./formats";
import { responseComplete } from "./quiz-practice";
import CategorySort from "./CategorySort";
import MedicalTerms, { type TermEntry } from "./MedicalTerms";
import { HotspotAnswer, HotspotImage } from "./Hotspot";
import MatrixFields from "./MatrixFields";
import PlotPoints from "./PlotPoints";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Flag, Star, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCountdown, useClock } from "./useCountdown";
import type { Workspace } from "./model";
import {
  answerRun,
  checkPractice,
  disclose,
  discloseDefinition,
  isSequence,
  isClassification,
  isTyped,
  markTestRubric,
  setItemMeta,
  setRunNote,
  setRunProgress,
  startRun,
  submitRun,
  type AssessmentRun,
  type ChoiceItem,
  type ChoiceFormat,
} from "./assessment";
import { MediaImage, Rich, RichInline } from "./ui";
import { NoteBox, selectedIn, useMarks } from "./QuizNotes";
import {
  DOMAIN_LABEL,
  FORMAT_LABEL,
  byDomain,
  currentMissed,
  runLines,
} from "./emt";

const mmss = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const wanted = (q: ChoiceItem) => FORMATS[q.format].wanted(q);
// What the learner picked, as readable lines.
export const responseLines = (q: ChoiceItem, response: string[]) =>
  FORMATS[q.format].lines(q, response);
export { displayOptions };
function RubricPoints({ item, met, disabled, change }: {
  item: ChoiceItem;
  met: string[];
  disabled?: boolean;
  change: (points: string[]) => void;
}) {
  return (
    <fieldset disabled={disabled} className="quiz-rubric">
      <legend>Tick each point your answer states.</legend>
      {item.options.map((option) => (
        <label key={option.id} className="check">
          <input type="checkbox" checked={met.includes(option.id)} onChange={(e) =>
            change(e.target.checked ? [...met, option.id] : met.filter((id) => id !== option.id))
          } />
          <RichInline text={option.text} />
        </label>
      ))}
    </fieldset>
  );
}

function PendingRubric({ item, save }: { item: ChoiceItem; save: (points: string[]) => void }) {
  const [points, setPoints] = useState<string[]>([]);
  return (
    <div>
      <div className="teach-callout">
        <strong>Model answer</strong>
        <Rich text={item.explanation} />
      </div>
      <RubricPoints item={item} met={points} change={setPoints} />
      <button className="primary" onClick={() => save(points)}>Save rubric mark</button>
    </div>
  );
}
// A row or blank that carries ___ shows its control inside the sentence.
const BLANK = /_{3,}/;
function inlineRow(text: string, control: ReactNode) {
  const at = text.match(BLANK);
  if (!at)
    return (
      <>
        <span className="quiz-match-prompt">
          <RichInline text={text} />
        </span>
        {control}
      </>
    );
  return (
    <span className="quiz-inline">
      <RichInline text={text.slice(0, at.index)} />
      {control}
      <RichInline text={text.slice(at.index! + at[0].length)} />
    </span>
  );
}
export function keyLines(q: ChoiceItem) {
  return responseLines(q, q.key);
}

export default function QuizRunner({
  w,
  runId,
  change,
  openSource,
  readCitation,
  reviewItemId,
  openRun,
  exit,
  glossary,
}: {
  w: Workspace;
  runId: string;
  change: (w: Workspace) => void;
  openSource: (id: string, revision?: string, page?: number) => void;
  readCitation?: (runId: string, itemId: string, source: ChoiceItem["source"]) => void;
  reviewItemId?: string;
  openRun: (id: string) => void;
  exit: () => void;
  glossary?: TermEntry[];
}) {
  const run = w.assessmentRuns?.find((r) => r.id === runId);
  const latest = useRef({ w, change });
  latest.current = { w, change };
  const [error, setError] = useState("");
  const [screen, setScreen] = useState<"question" | "review">("question");
  const [announce, setAnnounce] = useState("");
  const [orderText, setOrderText] = useState("");
  const [drag, setDrag] = useState(-1);
  const [sequenceEdit, setSequenceEdit] = useState<{
    optionId: string;
    message: string;
    focus: boolean;
    direction?: "up" | "down";
  } | null>(null);
  const sequence = useRef<HTMLDivElement>(null);
  const [reviewFilter, setReviewFilter] = useState("all");
  const [confirmIncomplete, setConfirmIncomplete] = useState(false);
  const confirmationHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (confirmIncomplete) confirmationHeading.current?.focus(); }, [confirmIncomplete]);
  const [reviewOpen, setReviewOpen] = useState(!!reviewItemId);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [crossed, setCrossed] = useState<Record<string, string[]>>({});
  const definitionSeen = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const promptBox = useRef<HTMLDivElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLHeadingElement>(null);
  const done = run?.submitted !== undefined;
  // An open run takes the page: the shell tucks the sidebar away until it ends.
  const focus = !!run && !done;
  useEffect(() => {
    if (!focus) return;
    document.body.dataset.quizFocus = "";
    return () => {
      delete document.body.dataset.quizFocus;
    };
  }, [focus]);
  const remaining = useCountdown(
    run && !done ? run.deadline : undefined,
    () => {
      const { w, change } = latest.current;
      const open = w.assessmentRuns?.find(
        (r) => r.id === runId && r.submitted === undefined,
      );
      if (open) change(submitRun(w, open.id));
    },
  );
  const now = useClock(1000, !!run && !done && run.deadline === undefined);
  const position = Math.min(run?.position ?? 0, (run?.items.length ?? 1) - 1);
  const q = run?.items[position];
  // Sequence editing state belongs to one question.
  useEffect(() => {
    setOrderText("");
    setDrag(-1);
    setSequenceEdit(null);
  }, [q?.id]);
  useLayoutEffect(() => {
    if (!sequenceEdit?.focus) return;
    const row = [...(sequence.current?.querySelectorAll<HTMLLIElement>("[data-sequence-option]") ?? [])]
      .find((el) => el.dataset.sequenceOption === sequenceEdit.optionId);
    const direction = sequenceEdit.direction;
    const preferred = direction && row?.querySelector<HTMLButtonElement>(`button[data-direction="${direction}"]:not(:disabled)`);
    (preferred || row?.querySelector<HTMLButtonElement>("button:not(:disabled)"))?.focus();
  }, [sequenceEdit]);
  useMarks(promptBox, (q && run?.highlights?.[q.id]) || []);
  const checked = (item: ChoiceItem) =>
    (w.questionAttempts || []).some(
      (a) => a.runId === runId && a.snapshot.id === item.id,
    );
  // Quiet the page chrome while a quiz is open (banners return when it closes).
  useEffect(() => {
    document.body.classList.add("quiz-focus");
    return () => document.body.classList.remove("quiz-focus");
  }, []);
  useEffect(() => {
    if (!done) (q?.id === reviewItemId ? result.current ?? heading.current : heading.current)?.focus();
  }, [position, screen, done, q?.id, reviewItemId]);
  useEffect(() => {
    if (done) (reviewHeading.current ?? summary.current)?.focus();
  }, [done]);
  useEffect(() => {
    if (remaining === 300) setAnnounce("Five minutes remain.");
    if (remaining === 60) setAnnounce("One minute remains.");
  }, [remaining]);
  const act = (fn: () => void) => {
    try {
      setError("");
      fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const go = (to: number) =>
    act(() => {
      if (!run) return;
      setScreen("question");
      setConfirmIncomplete(false);
      change(setRunProgress(w, run.id, { position: to }));
    });

  // Keyboard: 1-9 choose, Enter checks or continues, N/P or arrows move, F flags.
  useEffect(() => {
    if (!run || done || !q) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      const tag = el?.tagName;
      if (
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (tag === "INPUT" && (el as HTMLInputElement).type === "text")
      )
        return;
      const onButton = tag === "BUTTON" || tag === "A" || tag === "SUMMARY";
      const k = e.key;
      const exam = run.mode === "test";
      const isChecked = checked(q);
      if (screen === "review") return;
      if (/^[1-9]$/.test(k)) {
        e.preventDefault();
        choose(Number(k) - 1);
      } else if (k === "Enter" && !onButton) {
        e.preventDefault();
        primary();
      } else if (
        (k === "n" || k === "N" || (k === "ArrowRight" && tag !== "INPUT")) &&
        !mustAnswer
      ) {
        e.preventDefault();
        if (position < run.items.length - 1) go(position + 1);
        else if (exam) setScreen("review");
      } else if (
        (k === "p" || k === "P" || (k === "ArrowLeft" && tag !== "INPUT")) &&
        run.nav !== "forward" &&
        position > 0
      ) {
        e.preventDefault();
        go(position - 1);
      } else if ((k === "f" || k === "F") && exam) {
        e.preventDefault();
        toggleFlag();
      }
      void isChecked;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!run || !q)
    return (
      <section className="panel">
        <p>That quiz is no longer available.</p>
        <button onClick={exit}>Back to quizzes</button>
      </section>
    );
  const exam = run.mode === "test";
  const response = run.responses[q.id] || [];
  const isChecked = checked(q);
  const locked = !exam && isChecked;
  const answered = (item: ChoiceItem) => exam && item.format === "short-answer"
    ? !!run.responses[item.id]?.[0]?.trim()
    : responseComplete(item, run.responses[item.id] || []);
  const mustAnswer = exam && run.nav === "forward" && !answered(q);
  const flagged = (item: ChoiceItem) => !!run.flags?.includes(item.id);
  const progressCount = exam
    ? run.items.filter(answered).length
    : run.items.filter(checked).length;

  function put(next: string[], afterChange?: () => void) {
    act(() => {
      change(answerRun(w, run!.id, q!.id, next));
      afterChange?.();
    });
  }
  function choose(index: number) {
    if (locked) return;
    const next = FORMATS[q!.format].pick(q!, response, index);
    if (next) put(next);
  }
  // The star belongs to the question, not to this run: it writes the live item.
  const live = (itemId: string) =>
    (w.questionCollections || [])
      .flatMap((c) => c.items)
      .find((x) => x.id === itemId);
  function toggleStar() {
    const now = live(q!.id);
    if (now)
      act(() =>
        change(
          setItemMeta(w, now.id, {
            starred: now.meta?.starred ? undefined : true,
          }),
        ),
      );
  }
  function saveNote(itemId: string, patch: Parameters<typeof setRunNote>[3]) {
    act(() => change(setRunNote(latest.current.w, run!.id, itemId, patch)));
  }
  function highlight() {
    const text = selectedIn(promptBox.current);
    if (!text) return setError("Select some of the question text first.");
    const have = run!.highlights?.[q!.id] || [];
    saveNote(q!.id, { highlights: [...have, text] });
  }
  function toggleFlag() {
    const flags = run!.flags || [];
    act(() =>
      change(
        setRunProgress(w, run!.id, {
          flags: flagged(q!)
            ? flags.filter((f) => f !== q!.id)
            : [...flags, q!.id],
        }),
      ),
    );
  }
  function check() {
    act(() => {
      let next = checkPractice(w, run!.id, q!.id);
      next = disclose(next, run!.id, q!.id, "reveal");
      change(next);
      setTimeout(() => result.current?.focus(), 0);
    });
  }
  function primary() {
    if (exam) {
      if (mustAnswer) return;
      if (position < run!.items.length - 1) go(position + 1);
      else setScreen("review");
    } else if (!isChecked) {
      if (answered(q!)) check();
    } else if (position < run!.items.length - 1) go(position + 1);
    else act(() => change(submitRun(w, run!.id)));
  }
  function submit() {
    act(() => change(submitRun(w, run!.id)));
  }

  if (done) return Summary();

  function Summary() {
    const lines = runLines(w, run!);
    const graded = lines.filter((line) => !line.pending);
    const pending = lines.length - graded.length;
    const missed = currentMissed(w, lines);
    const hasDomains = lines.some(l => !!l.domain);
    const collectionGroups = new Map<string, {correct:number;total:number}>();
    if (!hasDomains) for (const line of graded) {
      const collectionId = run!.origins?.[line.q.id] || run!.collectionId;
      const name = w.questionCollections?.find(c => c.id === collectionId)?.title || line.q.source.title;
      const group = collectionGroups.get(name) || {correct:0,total:0};
      group.total++; if (line.correct) group.correct++; collectionGroups.set(name,group);
    }
    const domains = hasDomains ? [...byDomain(graded)] : [...collectionGroups];
    const correct = graded.filter((l) => l.correct).length;
    const open = reviewOpen,
      setOpen = setReviewOpen;
    const profile = run!.profile;
    const reviewLines = lines.map((line, index) => ({ line, index })).filter(({line}) => reviewFilter === "all" || (reviewFilter === "missed" && !line.correct && !line.pending) || (reviewFilter === "pending" && line.pending) || (reviewFilter === "flagged" && flagged(line.q)) || (reviewFilter === "starred" && live(line.q.id)?.meta?.starred) || (reviewFilter === "notes" && !!run!.notes?.[line.q.id]?.trim()));
    return (
      <section className="quiz-summary" aria-labelledby="quiz-summary-title">
        <div className="panel">
          <span className="eyebrow">
            {exam ? "Exam submitted" : "Practice finished"}
          </span>
          <h2 id="quiz-summary-title" tabIndex={-1} ref={summary}>
            {graded.length ? `${correct} of ${graded.length} correct` : "Awaiting rubric marks"}
          </h2>
          {pending > 0 && <p role="status">{pending} awaiting rubric marks</p>}
          {!exam && (
            <p>
              {lines.filter((l) => l.correct && l.assistance === "none").length}{" "}
              independent ·{" "}
              {lines.filter((l) => l.correct && l.assistance !== "none").length}{" "}
              after earlier feedback or a hint. Only independent answers grow a
              review streak.
            </p>
          )}
          <p className="muted">
            {exam
              ? "Each item is all or nothing. Unanswered items count as missed."
              : "Counted from your first check of each question. Unchecked questions count as missed."}{" "}
            This is a raw count for this sitting, not a readiness or pass
            estimate.
          </p>
          {profile?.scored && (
            <p className="quiz-note">
              Scored mock exam. {profile.reviewedFallbacks} of {lines.length}{" "}
              items were reviewed rather than verified.
            </p>
          )}
          {graded.length > 0 && <table className="quiz-table">
            <caption>{hasDomains ? "By domain" : "By collection or source"}</caption>
            <thead>
              <tr>
                <th scope="col">{hasDomains ? "Domain" : "Topic"}</th>
                <th scope="col">Correct</th>
                <th scope="col">Of</th>
              </tr>
            </thead>
            <tbody>
              {domains.map(([d, v]) => (
                <tr key={d}>
                  <th scope="row">
                    {!hasDomains ? d : d === "untagged"
                      ? "No domain set"
                      : DOMAIN_LABEL[d as keyof typeof DOMAIN_LABEL]}
                  </th>
                  <td>{v.correct}</td>
                  <td>{v.total}</td>
                </tr>
              ))}
            </tbody>
          </table>}
          <div className="row wrap quiz-actions">
            <button
              className="primary"
              disabled={!missed.length}
              onClick={() =>
                act(() => {
                  const next = startRun(
                    w,
                    {
                      id: run!.collectionId,
                      title: run!.title,
                      items: missed,
                      updated: Date.now(),
                    },
                    "practice",
                    missed,
                    0,
                    Date.now(),
                    {
                      origins: run!.origins
                        ? Object.fromEntries(
                            missed
                              .filter((m) => run!.origins![m.id])
                              .map((m) => [m.id, run!.origins![m.id]]),
                          )
                        : undefined,
                      profile: {
                        kind: "missed",
                        scored: false,
                        reviewedFallbacks: 0,
                      },
                    },
                  );
                  change(next);
                  openRun(next.assessmentRuns!.at(-1)!.id);
                })
              }
            >
              Practice missed ({missed.length})
            </button>
            <button onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? "Hide answers" : "Review answers"}
            </button>
            {pending > 0 && <button onClick={() => { setReviewFilter("pending"); setOpen(true); }}>
              Mark written answers ({pending})
            </button>}
            <button onClick={exit}>Back to quizzes</button>
          </div>
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        {open && <>
          <label>Show answers<select aria-label="Result review filter" value={reviewFilter} onChange={e => setReviewFilter(e.target.value)}>
            <option value="all">All questions</option><option value="missed">Missed or unchecked</option><option value="flagged">Flagged</option><option value="starred">Starred</option><option value="notes">With my notes</option>
            {(pending > 0 || reviewFilter === "pending") && <option value="pending">Awaiting marks</option>}
          </select></label>
          <p role="status">{reviewLines.length} of {lines.length} questions shown.</p>
          {reviewLines.map(({line,index}) => ReviewCard(index,line))}
        </>}
      </section>
    );
  }
  function ReviewCard(index: number, l: ReturnType<typeof runLines>[number]) {
    const item = l.q;
    const rubricAttempt = exam && item.format === "short-answer"
      ? w.questionAttempts?.find((a) => a.id === l.attemptId)
      : undefined;
    const given = rubricAttempt?.response ?? run!.responses[item.id] ?? [];
    return (
      <article className="panel quiz-review" key={l.q.id}>
        <h3 tabIndex={-1} ref={item.id === reviewItemId ? reviewHeading : undefined}>
          Question {index + 1} · {l.pending ? "Awaiting mark" : l.correct ? "Correct" : "Missed"}
          {flagged(item) ? " · Flagged" : ""}
          {live(item.id)?.meta?.starred ? " · Starred" : ""}
        </h3>
        {item.case && (
          <aside className="quiz-case" aria-label="Case">
            <strong>Case: {item.case.id}</strong>
            <Rich text={item.case.text} />
          </aside>
        )}
        <Rich text={item.prompt} />
        {item.image && item.format === "hotspot" && (
          <HotspotImage image={item.image} point={given} region={hotspotRegion(item.key)} />
        )}
        {item.image && item.format !== "hotspot" && (
          <MediaImage
            className="quiz-image"
            value={item.image.src}
            alt={item.image.alt}
          />
        )}
        <p>
          <strong>Your answer:</strong>{" "}
          {given.length ? responseLines(item, given).join(" · ") : "Unanswered"}
        </p>
        {l.pending ? (
          <PendingRubric item={item} save={(points) => act(() => {
            change(markTestRubric(latest.current.w, run!.id, item.id, points));
            setReviewFilter("all");
            requestAnimationFrame(() => summary.current?.focus());
          })} />
        ) : Rationale(item, given)}
        {!!run!.highlights?.[item.id]?.length && (
          <p>
            <strong>Highlighted:</strong>{" "}
            {run!.highlights![item.id].map((t) => (
              <mark key={t}>{t} </mark>
            ))}
          </p>
        )}
        <NoteBox
          key={item.id}
          itemId={item.id}
          value={run!.notes?.[item.id] ?? ""}
          label="Your note"
          save={(note) => saveNote(item.id, { note })}
        />
        {SourceButton(item)}
      </article>
    );
  }
  // Tags the way Albert shows standards, plus your own record on this question.
  function Chips(item: ChoiceItem) {
    const m = item.meta;
    const mine = (w.questionAttempts || []).filter(
      (a) => a.snapshot.id === item.id,
    );
    const chips = [
      m?.nremtDomain && DOMAIN_LABEL[m.nremtDomain],
      m?.aaosChapter !== undefined && `AAOS ch ${m.aaosChapter}`,
      m?.mentalAction,
      m?.pediatric && "Pediatric",
      m?.jurisdiction === "virginia" && "Virginia",
      m?.status && m.status !== "reviewed" && m.status,
    ].filter(Boolean) as string[];
    return (
      <div className="quiz-chips">
        {chips.map((c) => (
          <span className="badge" key={c}>
            {c}
          </span>
        ))}
        <span className="muted small">
          Your record here: {mine.filter((a) => a.correct).length} of{" "}
          {mine.length} correct
        </span>
      </div>
    );
  }
  function SourceButton(item: ChoiceItem) {
    return (
      <button
        onClick={() => {
          if (readCitation) readCitation(runId, item.id, item.source);
          else openSource(item.source.id, item.source.revision, item.source.page);
        }}
      >
        Read source · {item.source.title}
        {item.source.page ? `, p. ${item.source.page}` : ""}
      </button>
    );
  }
  function Rationale(item: ChoiceItem, given: string[]) {
    const isKey = (oid: string) =>
      item.key.includes(oid) || item.key.some((k) => k.endsWith("=" + oid));
    return (
      <div className="quiz-rationale">
        <div className="answer-line">
          {isSequence(item.format) ? <>
            <strong>Correct answer:</strong>
            <ol>
              {keyLines(item).map((t, i) => (
                <li key={i}>
                  <RichInline text={t} />
                </li>
              ))}
            </ol>
          </> : <p>
            <strong>Correct answer:</strong>{" "}
            {keyLines(item).map((t, i) => (
              <span key={i}>
                {i > 0 && " · "}
                <RichInline text={t} />
              </span>
            ))}
          </p>}
        </div>
        {item.format === "plot-points" && (
          <PlotPoints count={item.key.length / 2} values={item.key} label="Correct points" />
        )}
        {isClassification(item.format) && (
          <ul className="quiz-compare" aria-label="Row by row">
            {item.rows!.map((r) => {
              const col = (k: string[]) =>
                k.find((x) => x.startsWith(r.id + "="))?.split("=")[1];
              const mine = col(given),
                right = col(item.key);
              const name = (c?: string) =>
                item.options.find((o) => o.id === c)?.text;
              return (
                <li key={r.id}>
                  <strong>{mine === right ? "✓" : "✗"}</strong> {blankLabel(r.text)}:{" "}
                  {mine ? name(mine) : "no answer"}
                  {mine === right ? "" : ` (correct: ${name(right)})`}
                  {r.rationale ? ` — ${r.rationale}` : ""}
                </li>
              );
            })}
          </ul>
        )}
        {FORMATS[item.format].review && given.length > 0 && (
          <ul className="quiz-compare" aria-label="Part by part">
            {FORMATS[item.format].review!(item, given).map((p, i) => (
              <li key={i}>
                <strong>{p.ok ? "✓" : "✗"}</strong> <RichInline text={p.text} />
              </li>
            ))}
          </ul>
        )}
        {isSequence(item.format) && !FORMATS[item.format].review && given.length > 0 && (
          <div>
            <strong>Your order:</strong>
            <ol className="quiz-compare" aria-label="Your order">
              {given.map((g, i) => (
                <li key={g}>
                  <strong>{item.key[i] === g ? "✓" : "✗"}</strong>{" "}
                  {item.options.find((o) => o.id === g)?.text}
                </li>
              ))}
            </ol>
          </div>
        )}
        {item.explanation && item.format !== "short-answer" && (
          <div className="teach-callout">
            <span className="teach-label">Teach</span>
            <Rich text={item.explanation} />
          </div>
        )}
        {isTyped(item.format) || isClassification(item.format) ? null : (
          <ul className="quiz-options-why">
            {item.options.map((o) => {
              const picked = given.some(
                (r) => r === o.id || r.endsWith("=" + o.id),
              );
              return (
                <li key={o.id} className={isKey(o.id) ? "is-key" : undefined}>
                  <strong>
                    <RichInline text={o.text} />
                  </strong>
                  {isKey(o.id) ? " (correct)" : ""}
                  {picked ? " (you chose this)" : ""}
                  {": "}
                  <RichInline text={o.rationale || "No rationale written."} />
                </li>
              );
            })}
            {item.rows?.map((r) => (
              <li key={r.id}>
                <strong>
                  <RichInline text={r.text} />
                </strong>
                :{" "}
                <RichInline text={r.rationale || "No rationale written."} />
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // ---- the answer area for each format ----
  function Answer() {
    const item = q!;
    const dis = locked;
    const categorySort = () => <CategorySort item={item} response={response} locked={dis} onChange={put} />;
    const optionsTable = () => (
        <div className="quiz-table-wrap">
          <table className="quiz-table quiz-choice-table">
            <thead>
              <tr>
                <td />
                {item.options.map((o) => (
                  <th scope="col" key={o.id}>
                    <RichInline text={o.text} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {item.rows!.map((r) => {
                const cur = response.find((x) => x.startsWith(r.id + "="));
                return (
                  <tr key={r.id}>
                    <th scope="row">
                      <RichInline text={r.text} />
                    </th>
                    {item.options.map((o) => (
                      <td key={o.id}>
                        <input
                          type="radio"
                          name={run!.id + item.id + r.id}
                          disabled={dis}
                          aria-label={`${r.text}: ${o.text}`}
                          checked={cur === r.id + "=" + o.id}
                          onChange={() =>
                            put([
                              ...response.filter(
                                (x) => !x.startsWith(r.id + "="),
                              ),
                              r.id + "=" + o.id,
                            ])
                          }
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    const matching = () => (
        <ul className="quiz-match">
          {item.rows!.map((r) => {
            const cur = response.find((x) => x.startsWith(r.id + "="))?.split("=")[1] ?? "";
            return (
              <li key={r.id} className={BLANK.test(r.text) ? "inline" : undefined}>
                {inlineRow(r.text,
                <select
                  aria-label={`Answer for ${blankLabel(r.text)}`}
                  disabled={dis}
                  value={cur}
                  onChange={(e) => {
                    const pick = e.target.value;
                    // An answer belongs to one prompt: taking it frees the other prompt.
                    const rest = response.filter(
                      (x) => !x.startsWith(r.id + "=") && x.split("=")[1] !== pick,
                    );
                    put(pick ? [...rest, r.id + "=" + pick] : rest);
                  }}
                >
                  <option value="">Choose an answer</option>
                  {displayOptions(item).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.text}
                    </option>
                  ))}
                </select>)}
              </li>
            );
          })}
        </ul>
      );
    // Table rows that each carry one ___ read as sentences with the choice inside.
    const sentenceTable = () => (
        <ul className="quiz-match">
          {item.rows!.map((r) => (
            <li key={r.id} className="inline">
              {inlineRow(r.text,
              <select
                aria-label={`Choice for ${blankLabel(r.text)}`}
                disabled={dis}
                value={response.find((x) => x.startsWith(r.id + "="))?.split("=")[1] ?? ""}
                onChange={(e) => {
                  const rest = response.filter((x) => !x.startsWith(r.id + "="));
                  put(e.target.value ? [...rest, r.id + "=" + e.target.value] : rest);
                }}
              >
                <option value="">Choose</option>
                {item.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.text}
                  </option>
                ))}
              </select>)}
            </li>
          ))}
        </ul>
      );
    const cloze = () => (
        <ul className="quiz-match">
          {item.rows!.map((r) => {
            const cur = response.find((x) => x.startsWith(r.id + "="))?.slice(r.id.length + 1) ?? "";
            return (
              <li key={r.id} className={BLANK.test(r.text) ? "inline" : undefined}>
                {inlineRow(r.text,
                <input
                  type="text"
                  aria-label={blankLabel(r.text)}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={dis}
                  value={cur}
                  onChange={(e) => {
                    const rest = response.filter((x) => !x.startsWith(r.id + "="));
                    put(e.target.value ? [...rest, r.id + "=" + e.target.value] : rest);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      primary();
                    }
                  }}
                />)}
              </li>
            );
          })}
        </ul>
      );
    const answerReason = () => {
      const committed = response.length === 2;
      return (
        <div className="quiz-staged">
          <fieldset disabled={dis || committed} className="quiz-options">
            <legend>Step 1 · Your answer</legend>
            {item.options.map((o, i) => (
              <label key={o.id} className={"quiz-option" + (response[0] === o.id ? " picked" : "")}>
                {!committed && <span className="quiz-key" aria-hidden="true">{i + 1}</span>}
                <input
                  type="radio"
                  name={run!.id + item.id + "answer"}
                  checked={response[0] === o.id}
                  onChange={() => put([o.id])}
                />
                <span className="quiz-option-text"><RichInline text={o.text} /></span>
              </label>
            ))}
          </fieldset>
          {!committed ? (
            <button
              className="primary"
              disabled={dis || !response[0]}
              onClick={() => put([response[0], "why="])}
            >
              Lock in answer
            </button>
          ) : (
            <fieldset disabled={dis} className="quiz-options">
              <legend>Step 2 · Why? Your answer is locked</legend>
              {item.rows!.map((r, i) => (
                <label key={r.id} className={"quiz-option" + (response[1] === "why=" + r.id ? " picked" : "")}>
                  <span className="quiz-key" aria-hidden="true">{i + 1}</span>
                  <input
                    type="radio"
                    name={run!.id + item.id + "reason"}
                    checked={response[1] === "why=" + r.id}
                    onChange={() => put([response[0], "why=" + r.id])}
                  />
                  <span className="quiz-option-text"><RichInline text={r.text} /></span>
                </label>
              ))}
            </fieldset>
          )}
        </div>
      );
    };
    const shortAnswer = () => {
      const marked = response[1] === MARKED;
      const met = response.slice(2);
      return (
        <div className="quiz-short">
          <label>
            Your answer
            <textarea
              aria-label="Your answer"
              disabled={dis || (!exam && marked)}
              value={response[0] ?? ""}
              onChange={(e) => put(e.target.value ? [e.target.value] : [])}
            />
          </label>
          {exam ? <p className="muted">Mark this response after you submit the test.</p> : !marked ? (
            <button
              className="primary"
              disabled={dis || !response[0]?.trim()}
              onClick={() => put([response[0], MARKED])}
            >
              Show model answer and mark
            </button>
          ) : (
            <>
              <div className="teach-callout">
                <span className="teach-label">Model answer</span>
                <Rich text={item.explanation} />
              </div>
              <RubricPoints item={item} met={met} disabled={dis}
                change={(points) => put([response[0], MARKED, ...points])} />
            </>
          )}
        </div>
      );
    };
    const numberLine = () => {
      const [, , lo, hi, step] = item.key;
      const unit = item.options[0].text;
      const placed = response.length > 0;
      return (
        <div className={"quiz-line" + (placed ? " placed" : "")}>
          <p className="quiz-line-value" aria-live="polite">
            {placed ? `${response[0]} ${unit}` : "Move the marker to answer"}
          </p>
          <input
            type="range"
            aria-label={`Your answer in ${unit}`}
            min={lo}
            max={hi}
            step={step}
            disabled={dis}
            value={response[0] ?? lo}
            onChange={(e) => put([e.target.value])}
            onPointerDown={(e) => {
              if (!placed) put([(e.target as HTMLInputElement).value]);
            }}
          />
          <div className="quiz-line-ends" aria-hidden="true">
            <span>{lo} {unit}</span>
            <span>{hi} {unit}</span>
          </div>
        </div>
      );
    };
    const numeric = () => (
        <div className="quiz-blank">
          <label>
            Your answer
            <span className="row">
              <input
                type="text"
                inputMode="decimal"
                aria-label="Your answer"
                autoComplete="off"
                spellCheck={false}
                disabled={dis}
                value={response[0] ?? ""}
                onChange={(e) => put(e.target.value ? [e.target.value] : [])}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    primary();
                  }
                }}
              />
              {item.key[2] !== UNIT_CONVERSION && <span className="quiz-unit">{item.options[0].text}</span>}
            </span>
          </label>
          {item.key[2] === UNIT_CONVERSION && (
            <p className="muted small">Accepted units {compatibleUnits(item.options[0].text).join(", ")}.
              A number by itself is taken as {item.options[0].text}.</p>
          )}
        </div>
      );
    const exactText = () => <label>Your answer<textarea aria-label="Your answer" spellCheck={false}
        autoCapitalize="off" disabled={dis} value={response[0] ?? ""}
        onChange={e => put(e.target.value ? [e.target.value] : [])} /></label>;
    const fillBlank = () => (
        <div className="quiz-blank">
          <label>
            Your answer
            <input
              type="text"
              aria-label="Your answer"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={dis}
              value={response[0] ?? ""}
              onChange={(e) => put(e.target.value ? [e.target.value] : [])}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  primary();
                }
              }}
            />
          </label>
        </div>
      );
    const options = () => {
    const cross = crossed[item.id] || [];
    return (
      <fieldset disabled={dis} className="quiz-options">
        <legend className="sr-only">Answer choices</legend>
        {item.options.map((o, i) => {
          const on = response.includes(o.id);
          const isKey = item.key.includes(o.id);
          const out = cross.includes(o.id);
          return (
            <div className="quiz-option-row" key={o.id}>
              <label
                className={
                  "quiz-option" +
                  (out ? " crossed" : "") +
                  (on ? " picked" : "") +
                  (locked && isKey ? " is-key" : "") +
                  (locked && on && !isKey ? " is-wrong" : "")
                }
              >
                <span className="quiz-key" aria-hidden="true">
                  {i + 1}
                </span>
                <input
                  type={item.format === "single-choice" ? "radio" : "checkbox"}
                  name={run!.id + item.id}
                  checked={on}
                  onChange={() => choose(i)}
                />
                <span className="quiz-option-text">
                  <RichInline text={o.text} />
                </span>
                {locked && isKey && <span className="quiz-tag">Correct</span>}
                {locked && on && !isKey && (
                  <span className="quiz-tag">Your choice</span>
                )}
              </label>
              {!locked && (
                <button
                  className="quiz-cross"
                  aria-pressed={out}
                  aria-label={`${out ? "Restore" : "Cross out"} option ${i + 1}`}
                  onClick={() =>
                    setCrossed({
                      ...crossed,
                      [item.id]: out
                        ? cross.filter((x) => x !== o.id)
                        : [...cross, o.id],
                    })
                  }
                >
                  <s aria-hidden="true">abc</s>
                </button>
              )}
            </div>
          );
        })}
      </fieldset>
    );
    };
    // One answer area per format: a new format fails to compile until it has one.
    const areas: Record<ChoiceFormat, () => ReactNode> = {
      "single-choice": options,
      "multiple-response": options,
      "category-sort": categorySort,
      "options-table": () =>
        item.rows!.every((r) => BLANK.test(r.text)) ? sentenceTable() : optionsTable(),
      matching,
      cloze,
      "tiered-order": Sequence,
      "answer-reason": answerReason,
      "short-answer": shortAnswer,
      "number-line": numberLine,
      "build-list": Sequence,
      ordering: Sequence,
      "fill-blank": fillBlank,
      "exact-text": exactText,
      numeric,
      hotspot: () => locked && item.image
        ? <HotspotImage image={item.image} point={response} region={hotspotRegion(item.key)} />
        : <HotspotAnswer item={item} response={response} change={put} />,
      matrix: () => <MatrixFields {...matrixSize(item.key)!} values={response} change={dis ? undefined : put} />,
      "plot-points": () => <PlotPoints count={item.key.length / 2} values={response}
        label="Your plotted points" change={dis ? undefined : put} />,
      polynomial: fillBlank,
    };
    return areas[item.format]();
  }
  function Sequence() {
    const item = q!;
    const free = displayOptions(item).filter((o) => !response.includes(o.id));
    const text = orderText,
      setText = setOrderText;
    const name = (oid: string) => item.options.find((o) => o.id === oid)!.text;
    const edit = (next: string[], optionId: string, message: string, focus: boolean, direction?: "up" | "down") =>
      put(next, () => setSequenceEdit({ optionId, message, focus, direction }));
    const move = (from: number, to: number, focus = false) => {
      if (locked || from === to || from < 0 || from >= response.length || to < 0 || to >= response.length) return;
      const next = [...response];
      const [oid] = next.splice(from, 1);
      next.splice(to, 0, oid);
      edit(next, oid, `${name(oid)} moved to position ${to + 1}.`, focus, to < from ? "up" : "down");
    };
    return (
      <div className="quiz-seq" ref={sequence}>
        <div className="sr-only" role="status">{sequenceEdit?.message}</div>
        <div>
          <h4>Available</h4>
          <ul>
            {free.map((o, i) => (
              <li key={o.id} data-sequence-option={o.id}>
                <button
                  disabled={locked}
                  onClick={(e) => edit([...response, o.id], o.id,
                    `${o.text} added at position ${response.length + 1}.`, e.detail === 0)}
                >
                  <span className="quiz-key" aria-hidden="true">
                    {i + 1}
                  </span>
                  Add: <RichInline text={o.text} />
                </button>
              </li>
            ))}
            {!free.length && <li className="muted">Everything is placed.</li>}
          </ul>
        </div>
        <div>
          <h4>Your list, in order</h4>
          <ol aria-label="Your list">
            {response.map((oid, i) => (
              <li
                key={oid}
                data-sequence-option={oid}
                draggable={!locked}
                onDragStart={() => { if (!locked) setDrag(i); }}
                onDragEnd={() => setDrag(-1)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (drag >= 0) move(drag, i);
                  setDrag(-1);
                }}
              >
                <span>{name(oid)}</span>
                <span className="row">
                  <button
                    disabled={locked || i === 0}
                    data-direction="up"
                    aria-label={`Move ${name(oid)} up`}
                    onClick={(e) => move(i, i - 1, e.detail === 0)}
                  >
                    ↑
                  </button>
                  <button
                    disabled={locked || i === response.length - 1}
                    data-direction="down"
                    aria-label={`Move ${name(oid)} down`}
                    onClick={(e) => move(i, i + 1, e.detail === 0)}
                  >
                    ↓
                  </button>
                  <button
                    disabled={locked}
                    aria-label={`Remove ${name(oid)}`}
                    onClick={(e) => edit(response.filter((r) => r !== oid), oid,
                      `${name(oid)} returned to Available.`, e.detail === 0)}
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
            {!response.length && (
              <li className="muted quiz-empty">Nothing placed yet.</li>
            )}
          </ol>
        </div>
        <details className="quiz-fallback">
          <summary>Type the order instead</summary>
          <ol className="quiz-numbered">
            {displayOptions(item).map((o) => (
              <li key={o.id}>
                <RichInline text={o.text} />
              </li>
            ))}
          </ol>
          <label>
            Order as numbers, like 3 1 2
            <input
              value={text}
              disabled={locked}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <button
            disabled={locked}
            onClick={() => {
              const picks = text
                .split(/[\s,]+/)
                .filter(Boolean)
                .map(Number);
              if (
                picks.some(
                  (n) =>
                    !Number.isInteger(n) || n < 1 || n > item.options.length,
                ) ||
                new Set(picks).size !== picks.length
              )
                return setError("Use each listed number once.");
              put(picks.map((n) => displayOptions(item)[n - 1].id));
            }}
          >
            Apply order
          </button>
        </details>
      </div>
    );
  }

  // ---- review screen (exam mode) ----
  if (screen === "review") {
    const unanswered = run.items.filter((i) => !answered(i)).length;
    const flaggedCount = run.items.filter(flagged).length;
    return (
      <section className="quiz-shell" aria-labelledby="quiz-review-title">
        {Header()}
        <div className="panel">
          <h2 id="quiz-review-title" tabIndex={-1} ref={heading}>
            Review before you submit
          </h2>
          <p>
            {run.items.length - unanswered} answered · {unanswered} unanswered ·{" "}
            {flaggedCount} flagged
          </p>
          {run.nav === "forward" ? (
            <p className="muted">
              This exam does not go back: earlier answers are final.
            </p>
          ) : (
            <ol className="quiz-grid" aria-label="Questions">
              {run.items.map((item, i) => (
                <li key={item.id}>
                  <button
                    className={
                      (answered(item) ? "answered " : "") +
                      (flagged(item) ? "flagged" : "")
                    }
                    aria-label={`Question ${i + 1}: ${answered(item) ? "answered" : "unanswered"}${flagged(item) ? ", flagged" : ""}`}
                    onClick={() => go(i)}
                  >
                    {i + 1}
                    {flagged(item) && <Flag size={12} aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ol>
          )}
          <div className="row wrap quiz-actions">
            {run.nav !== "forward" && (
              <button onClick={() => go(run.items.length - 1)}>
                Back to questions
              </button>
            )}
            <button className="primary" onClick={() => unanswered ? setConfirmIncomplete(true) : submit()}>
              Submit exam
            </button>
          </div>
          {confirmIncomplete && <div className="quiz-confirm" role="alertdialog" aria-modal="false" aria-labelledby="incomplete-title">
            <h3 id="incomplete-title" tabIndex={-1} ref={confirmationHeading}>Submit with incomplete answers?</h3>
            <p>{unanswered} question{unanswered === 1 ? " is" : "s are"} incomplete. Missing or incorrect responses count as missed under this quiz's existing scoring rules.</p>
            <button onClick={() => { setConfirmIncomplete(false); go(run.items.findIndex(item => !answered(item))); }}>Continue working</button>
            <button className="primary" onClick={submit}>Submit incomplete exam</button>
          </div>}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
      </section>
    );
  }

  function Header() {
    const limit = run!.deadline !== undefined;
    const elapsed = Math.floor(((limit ? 0 : now) - run!.started) / 1000);
    return (
      <header className="quiz-header">
        <div className="row between wrap">
          <div>
            <span className="eyebrow">
              {exam ? "Test · answers after you submit" : "Practice · answer shown after each check"}
            </span>
            <strong>{run!.title}</strong>
          </div>
          <div className="row">
            {limit ? (
              <span
                role="timer"
                aria-label="Time remaining"
                className={
                  "quiz-timer" + ((remaining ?? 0) <= 300 ? " low" : "")
                }
              >
                {mmss(remaining ?? 0)}
              </span>
            ) : (
              <span
                className="quiz-timer muted"
                aria-label="Time since you started"
              >
                {mmss(Math.max(0, elapsed))}
              </span>
            )}
            <button onClick={exit} aria-label="Leave this quiz">
              <X size={16} aria-hidden="true" /> Leave
            </button>
          </div>
        </div>
        <div
          className="quiz-progress"
          role="progressbar"
          aria-label={exam ? "Questions answered" : "Questions checked"}
          aria-valuemin={0}
          aria-valuemax={run!.items.length}
          aria-valuenow={progressCount}
        >
          <div
            style={{ width: `${(progressCount / run!.items.length) * 100}%` }}
          />
        </div>
        <div className="sr-only" role="status" aria-live="polite">
          {announce}
        </div>
      </header>
    );
  }

  const events = run.events.filter(
    (e) => e.itemId === q.id && e.kind === "hint",
  );
  const last = position === run.items.length - 1;
  return (
    <section className="quiz-shell" aria-label="Quiz">
      {Header()}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {run.nav !== "forward" && <details className="quiz-question-nav"><summary>Questions in this run · {progressCount} of {run.items.length} {exam ? "complete" : "checked"}</summary>
        <ol className="quiz-grid" aria-label="Question navigator">{run.items.map((item,i) => <li key={item.id}><button
          aria-current={i === position ? "step" : undefined}
          className={(answered(item) ? "answered " : "") + (flagged(item) ? "flagged" : "")}
          aria-label={`Go to question ${i+1}: ${checked(item) ? "checked" : answered(item) ? "complete" : (run.responses[item.id]?.length ? "incomplete" : "not answered")}${flagged(item) ? ", flagged" : ""}`}
          onClick={() => go(i)}>{i+1}{flagged(item) && <Flag size={12} aria-hidden="true" />}</button></li>)}</ol>
      </details>}
      <article className="panel quiz-card">
        <div className="row between wrap">
          <span className="badge">
            {q.format === "single-choice" &&
            q.options.length === 2 &&
            q.options.every((o) => /^(true|false)$/i.test(o.text.trim()))
              ? "True or false"
              : FORMAT_LABEL[q.format]}{" "}
            · {wanted(q)}
          </span>
          <span className="row">
            {live(q.id) && (
              <button
                aria-pressed={!!live(q.id)?.meta?.starred}
                className={live(q.id)?.meta?.starred ? "flag-on" : ""}
                onClick={toggleStar}
              >
                <Star size={15} aria-hidden="true" />{" "}
                {live(q.id)?.meta?.starred ? "Starred" : "Star"}
              </button>
            )}
            {exam && (
              <button
                aria-pressed={flagged(q)}
                className={flagged(q) ? "flag-on" : ""}
                onClick={toggleFlag}
              >
                <Flag size={15} aria-hidden="true" />{" "}
                {flagged(q) ? "Flagged" : "Flag"}
              </button>
            )}
          </span>
        </div>
        <h2 tabIndex={-1} ref={heading} className="quiz-count">
          Question {position + 1} of {run.items.length}
        </h2>
        <div className="quiz-prompt" ref={promptBox}>
          {q.case && (
            <aside className="quiz-case" aria-label="Case">
              <strong>Case: {q.case.id}</strong>
              <Rich text={q.case.text} />
            </aside>
          )}
          <Rich text={q.prompt} />
          {q.image && q.format !== "hotspot" && (
            <MediaImage
              className="quiz-image"
              value={q.image.src}
              alt={q.image.alt}
            />
          )}
        </div>
        {!exam && !isChecked && <MedicalTerms entries={glossary} openSource={openSource} text={[q.case?.text || "", q.prompt].join(" ")} onOpen={(term) => {
          const key = q.id + ":" + term;
          if (definitionSeen.current.has(key)) return;
          definitionSeen.current.add(key);
          act(() => change(discloseDefinition(w, run.id, q.id, term)));
        }} />}
        <div className="row wrap quiz-marks">
          <button onClick={highlight}>Highlight selected text</button>
          {(run.highlights?.[q.id] || []).map((t) => (
            <span className="quiz-mark-chip" key={t}>
              <mark>{t}</mark>
              <button
                aria-label={`Remove highlight: ${t}`}
                onClick={() =>
                  saveNote(q.id, {
                    highlights: (run.highlights?.[q.id] || []).filter(
                      (x) => x !== t,
                    ),
                  })
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
        {Answer()}
        <details className="quiz-notes" open={!!run.notes?.[q.id]}>
          <summary>Note on this question</summary>
          <NoteBox
            key={q.id}
            itemId={q.id}
            value={run.notes?.[q.id] ?? ""}
            save={(note) => saveNote(q.id, { note })}
          />
        </details>
        {!exam && !isChecked && q.hints.length > events.length && (
          <button
            onClick={() => act(() => change(disclose(w, run.id, q.id, "hint")))}
          >
            Show hint (counts as assisted)
          </button>
        )}
        {events.map((e) => (
          <p className="feedback" key={e.id}>
            Hint: {e.text}
          </p>
        ))}
        {!exam &&
          !isChecked &&
          run.events
            .filter((e) => e.itemId === q.id && e.kind === "prior-exposure")
            .map((e) => (
              <p className="feedback" key={e.id}>
                Recent feedback: {e.text}
              </p>
            ))}
        {!exam && isChecked && (
          <div className="quiz-result" tabIndex={-1} ref={result} role="status">
            <h3>
              {(() => {
                const a = (w.questionAttempts || []).find(
                  (a) => a.runId === run.id && a.snapshot.id === q.id,
                );
                return `${a?.correct ? "✓ Correct" : "✗ Not correct"} · ${
                  a?.assistance === "none"
                    ? "independent response"
                    : "assisted response (earlier feedback, a hint or recent exposure)"
                }`;
              })()}
            </h3>
            {Rationale(q, response)}
            {Chips(q)}
            {SourceButton(q)}
          </div>
        )}
      </article>
      <nav className="quiz-bar" aria-label="Quiz navigation">
        {run.nav !== "forward" ? (
          <button disabled={position === 0} onClick={() => go(position - 1)}>
            <ChevronLeft size={16} aria-hidden="true" /> Previous
          </button>
        ) : (
          <span />
        )}
        {exam && run.nav !== "forward" && (
          <button onClick={() => setScreen("review")}>Review</button>
        )}
        {!exam && !isChecked ? (
          <button
            className="primary"
            disabled={!answered(q)}
            onClick={check}
          >
            Check answer
          </button>
        ) : (
          <button className="primary" disabled={mustAnswer} onClick={primary}>
            {exam
              ? last
                ? "Review and submit"
                : "Next"
              : last
                ? "Finish"
                : "Next"}{" "}
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
      </nav>
      <p className="muted quiz-keys">
        {q ? FORMATS[q.format].keys : "Keys: 1–9 choose"} · Enter {exam ? "next" : "check, then next"} · N next
        {run.nav === "forward" ? "" : " · P back"}
        {exam ? " · F flag" : ""}
      </p>
    </section>
  );
}
