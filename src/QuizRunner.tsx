import type { Refusable } from "./useWorkspace";
import { answerReviewCsv } from "./answer-review-csv";
import { saveFile } from "./storage";
import { ExportStatus, useExportBusy, useExportJob } from "./ExportStatus";
import { QuestionPager, questionPageStart } from "./QuestionPager";
import { FORMATS, MARKED, UNIT_CONVERSION, blankLabel, compatibleUnits, displayOptions, hotspotRegion, matrixSize } from "./formats";
import { responseComplete } from "./quiz-practice";
import { practiceRecord } from "./quiz-history";
import CategorySort from "./CategorySort";
import MedicalTerms, { type TermEntry } from "./MedicalTerms";
import { HotspotAnswer, HotspotImage } from "./Hotspot";
import MatrixFields from "./MatrixFields";
import PlotPoints from "./PlotPoints";
import SubmittedAnswer from "./SubmittedAnswer";
import StructuredFeedback from "./StructuredFeedback";
import EarlierChoices from "./EarlierChoices";
import LastMiss from "./LastMiss";
import QuizShortcuts from "./QuizShortcuts";
import { readQuizShortcuts, writeQuizShortcuts } from "./quiz-shortcuts";
import PracticeNext from "./PracticeNext";
import QuizCalculator from "./QuizCalculator";
import { startTransferPractice, transferPractice } from "./transfer-practice";
import { reviewPracticeItems, startReviewPractice } from "./quiz-review-practice";
import { questionObjectiveChoices } from "./question-objective-choices";
import QuizDiagnostics, { assignmentNames, type DiagnosticGrouping, quizDiagnostics, matchesQuizDiagnostic } from "./QuizDiagnostics";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, Flag, Star, ChevronLeft, ChevronRight, X } from "lucide-react";
import QuizClock from "./QuizClock";
import QuizNavigator from "./QuizNavigator";
import type { Workspace } from "./model";
import {
  answerRun,
  asTyped,
  checkPractice,
  disclose,
  discloseDefinition,
  isSequence,
  isClassification,
  isTyped,
  markTestRubric,
  setItemMeta,
  setRunNote,
  partOfItem,
  setRunProgress,
  setRunEliminated,
  startRun,
  submitRun,
  type AssessmentRun,
  type ChoiceItem,
  type ChoiceFormat,
  type ChoiceAttempt,
} from "./assessment";
import { MediaImage, Rich, RichInline } from "./ui";
import { missMap, type MissEntry } from "./miss-map";
import { NoteBox, QuizMarkControls, SavedMarks, useMarks } from "./QuizNotes";
import {
  DOMAIN_LABEL,
  FORMAT_LABEL,
  currentMissed,
  quizRunLookup,
  runLines,
} from "./emt";
import { AgentCheckedBadge, stillAgentChecked } from "./agent-checked";

const wanted = (q: ChoiceItem) => FORMATS[q.format].wanted(q);
type ReviewView = { topic: string; filter: string; grouping: DiagnosticGrouping; page: number };
// A single in-memory handoff belongs to this tab and contains no passage or
// response text. Direct opens in another tab retain their ordinary defaults.
let citationReview: { runId: string; itemId: string; view: ReviewView; pendingLaunch?: boolean } | undefined;
const citationViewKey = "lumen.quiz-citation-view.v1";
function scopeToken(value: string) {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < value.length; i++) { a = Math.imul(a ^ value.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ value.charCodeAt(i); }
  return `${value.length}:${a >>> 0}:${b >>> 0}`;
}
function rememberCitationView(runId: string, itemId: string, view: ReviewView, pendingLaunch = false) {
  citationReview = { runId, itemId, view, pendingLaunch };
  try {
    const body = JSON.stringify({ runId, itemId, topicToken: scopeToken(view.topic), filter: view.filter, grouping: view.grouping, ...(pendingLaunch ? { pendingLaunch: true } : {}) });
    if (body.length <= 8192) sessionStorage.setItem(citationViewKey, body);
    else sessionStorage.removeItem(citationViewKey);
  } catch { /* Memory still supports citation return when storage is unavailable. */ }
}
export function prepareUnmarkedQuizReview(runId: string, itemId: string) {
  rememberCitationView(runId, itemId, { topic: "all", filter: "pending", grouping: "topic", page: 0 }, true);
}
export function clearUnmarkedQuizReview() {
  if (citationReview?.pendingLaunch) citationReview = undefined;
  try {
    const raw = sessionStorage.getItem(citationViewKey);
    if (raw && raw.length <= 8192 && JSON.parse(raw)?.pendingLaunch === true) sessionStorage.removeItem(citationViewKey);
  } catch { /* An optional launch handoff never blocks ordinary results. */ }
}
function rememberedCitationView(w: Workspace, run: AssessmentRun, itemId?: string): ReviewView | undefined {
  if (citationReview?.runId === run.id && citationReview.itemId === itemId) return citationReview.view;
  try {
    const raw = sessionStorage.getItem(citationViewKey);
    if (!raw || raw.length > 8192) return;
    const saved = JSON.parse(raw);
    if (saved.runId !== run.id || saved.itemId !== itemId || typeof saved.filter !== "string" || saved.filter.length > 32 || !["topic", "objective", "assignment"].includes(saved.grouping)) return;
    const lines = runLines(w, run);
    const scopes = ["all", ...quizDiagnostics(lines).map(group => group.id), ...quizDiagnostics(lines, "objective").map(group => group.id), ...quizDiagnostics(lines, "assignment").map(group => group.id)];
    const topic = scopes.find(id => scopeToken(id) === saved.topicToken);
    return { topic: topic ?? "missing-scope", filter: saved.filter, grouping: saved.grouping, page: 0 };
  } catch { return; }
}
function matchesReviewFilter(w: Workspace, run: AssessmentRun, line: ReturnType<typeof runLines>[number], response: string[], filter: string) {
  const q = line.q;
  return filter === "all" || (filter === "correct" && line.correct && !line.pending) || (filter === "helped" && !line.pending && responseHadHelp(line.assistance)) || (filter === "unknown" && !line.pending && line.assistance === "unknown") || (filter === "unfinished" && !!unfinishedResponse(q, response, run.mode, !!line.attemptId)) || (filter === "missed" && !line.correct && !line.pending) || (filter === "pending" && line.pending) || (filter === "flagged" && !!run.flags?.includes(q.id)) || (filter === "starred" && !!quizRunLookup(w, run.id).live.get(q.id)?.meta?.starred) || (filter === "notes" && !!run.notes?.[q.id]?.trim()) || (filter === "marked" && (!!run.highlights?.[q.id]?.length || !!run.underlines?.[q.id]?.length));
}
export function quizReviewSelection(w: Workspace, run: AssessmentRun, itemId?: string, remembered?: ReviewView): ReviewView {
  if (!itemId) return { topic: "all", filter: "all", grouping: "topic", page: 0 };
  const lines = runLines(w, run), lookup = quizRunLookup(w, run.id);
  const response = (q: ChoiceItem) => { const a = lookup.attempts?.get(q.id); return a ? asTyped(run, a) : run.responses[q.id] ?? []; };
  const target = lines.find(line => line.q.id === itemId);
  const valid = target && remembered && matchesQuizDiagnostic(target.q, remembered.topic) && matchesReviewFilter(w, run, target, response(target.q), remembered.filter);
  const topic = valid ? remembered.topic : "all", filter = valid ? remembered.filter : "all";
  const filtered = lines.filter(line => matchesQuizDiagnostic(line.q, topic) && matchesReviewFilter(w, run, line, response(line.q), filter));
  const index = filtered.findIndex(line => line.q.id === itemId);
  return { topic, filter, grouping: remembered?.grouping === "assignment" && run.items.some(item => item.objectiveId) ? "assignment" : remembered?.grouping === "objective" && lines.some(line => quizDiagnostics([line], "objective").some(group => group.id.startsWith("objective:"))) ? "objective" : "topic", page: Math.floor(Math.max(0, index) / 10) };
}
// What the learner picked, as readable lines.
export const responseLines = (q: ChoiceItem, response: string[]) =>
  FORMATS[q.format].lines(q, response);
export { displayOptions };
export const responseHadHelp = (assistance: ChoiceAttempt["assistance"] | undefined) =>
  assistance === "assisted" || assistance === "revealed";
export function responseAssistanceLabel(assistance: ChoiceAttempt["assistance"] | undefined) {
  return assistance === "none" ? "independent response"
    : assistance === "assisted" ? "after help or earlier feedback"
      : assistance === "revealed" ? "after an answer reveal"
        : assistance === "unknown" ? "independence unknown" : "not checked";
}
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

function ModelAnswer({ text }: { text: string }) {
  return <div className="teach-callout">
    <span className="teach-label">Model answer</span>
    <Rich text={text} />
  </div>;
}

function PendingRubric({ item, save }: { item: ChoiceItem; save: (points: string[]) => void }) {
  const [points, setPoints] = useState<string[]>([]);
  return (
    <div>
      <ModelAnswer text={item.explanation} />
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

export type UnfinishedResponse = "unanswered" | "incomplete" | "unchecked";
export function unfinishedResponse(item: ChoiceItem, response: string[], mode: AssessmentRun["mode"], checked: boolean): UnfinishedResponse | undefined {
  const hasAnswer = item.format === "short-answer" ? !!response[0]?.trim() : response.some((value) => value.trim());
  if (!hasAnswer) return "unanswered";
  // Tests collect written text before the separate, post-submit rubric mark.
  if (mode === "test" && item.format === "short-answer")
    return response[0]?.trim() ? undefined : "unanswered";
  if (!responseComplete(item, response)) return "incomplete";
  if (mode === "practice" && !checked) return "unchecked";
}
export function examReviewQuestions(run: AssessmentRun, filter: string, page: number) {
  const questions = run.items.map((item, index) => ({ item, index,
    status: unfinishedResponse(item, run.responses[item.id] || [], "test", false) ?? "answered",
    flagged: !!run.flags?.includes(item.id),
  }));
  const filtered = questions.filter(q => filter === "all" || (filter === "flagged" ? q.flagged : q.status === filter));
  const size = 20, first = questionPageStart(page, filtered.length, size);
  return { questions, filtered, first, size, visible: filtered.slice(first, first + size) };
}
const unfinishedLabels: Record<UnfinishedResponse, string> = {
  unanswered: "Unanswered", incomplete: "Incomplete response", unchecked: "Not checked",
};

// Rehearsal parts (XR3): where this question sits, and a way to move between
// parts when the run allows going back.
function PartBar({ run, itemId, go }: { run: AssessmentRun; itemId: string; go: (to: number) => void }) {
  const parts = run.profile?.parts ?? [];
  const part = partOfItem(run, itemId);
  // Count in run order, which can differ from draw order once cases are grouped.
  const inPart = part ? run.items.map((x) => x.id).filter((id) => part.items.includes(id)) : [];
  const firstOf = (id: string) => run.items.findIndex((x) => parts.find((p) => p.id === id)?.items.includes(x.id));
  return (
    <div className="quiz-part row wrap">
      <p className="muted small">
        {part ? `${part.label}: question ${inPart.indexOf(itemId) + 1} of ${inPart.length}` : "Not in a part"}
      </p>
      {parts.length > 1 && run.nav !== "forward" && (
        <label className="small">Go to part
          <select value={part?.id ?? ""} onChange={(e) => { const to = firstOf(e.target.value); if (to >= 0) go(to); }}>
            {!part && <option value="">Choose a part</option>}
            {parts.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.items.length})</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

// Results by part (XR4): a raw count per part, not a readiness estimate.
export function ResultsByPart({ run, lines }: { run: AssessmentRun; lines: ReturnType<typeof runLines> }) {
  const parts = run.profile?.parts;
  if (!parts?.length) return null;
  return (
    <div className="quiz-table-wrap" role="region" aria-labelledby="results-by-part-title" tabIndex={0}>
      <h3 id="results-by-part-title">Results by part</h3>
      <table className="quiz-table quiz-diagnostics" aria-labelledby="results-by-part-title">
        <thead><tr><th scope="col">Part</th><th scope="col">Correct</th><th scope="col">Missed or unchecked</th><th scope="col">Awaiting mark</th></tr></thead>
        <tbody>
          {parts.map((p) => {
            const own = lines.filter((l) => p.items.includes(l.q.id));
            const pending = own.filter((l) => l.pending).length;
            const correct = own.filter((l) => !l.pending && l.correct).length;
            return (
              <tr key={p.id}>
                <th scope="row">{p.label}</th>
                <td data-label="Correct">{!own.length ? "No questions" : pending === own.length ? "Not marked yet" : `${correct} of ${own.length - pending}`}</td>
                <td data-label="Missed or unchecked">{!own.length ? "No questions" : pending === own.length ? "Not marked yet" : own.length - correct - pending}</td>
                <td data-label="Awaiting mark">{pending}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function MissesByGuide({ w, run }: { w: Workspace; run: AssessmentRun }) {
  const map = useMemo(() => missMap(w, run), [w, run]);
  if (!map.groups.length && !map.unlinked.length) return null;
  const tail = (entry: MissEntry) => [
    entry.part ? `missed in ${entry.part}` : "",
    entry.newerRevision ? `written from ${entry.revisionUsed}; the guide has changed since` : "",
    entry.inRevisionUsed === false ? "item not found in that revision" : "",
  ].filter(Boolean).join(" · ");
  return (
    <section className="miss-map" aria-labelledby="miss-map-title">
      <h3 id="miss-map-title">Misses by guide section</h3>
      {map.groups.length > 0 && <p className="muted small">Each link opens the guide item the question was made from.</p>}
      {map.groups.map((group) => (
        <div key={group.guideId}>
          <h4>{group.title}</h4>
          {group.sections.map((section) => (
            <div key={section.label}>
              <p><strong>{section.label}</strong> · {section.entries.length} missed</p>
              <ul>
                {section.entries.map((entry) => (
                  <li key={entry.itemId}>
                    {entry.href ? <a href={entry.href}>{entry.prompt || "Open guide item"}</a> : entry.prompt}
                    {tail(entry) && <span className="muted small"> · {tail(entry)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
      {map.unlinked.length > 0 && <div>
        <h4>Not linked to a guide</h4>
        <ul>
          {map.unlinked.map((entry) => (
            <li key={entry.itemId}>{entry.prompt}{entry.part && <span className="muted small"> · missed in {entry.part}</span>}</li>
          ))}
        </ul>
      </div>}
    </section>
  );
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
  exitLabel = "Back to quizzes",
  leaveLabel,
  glossary,
  compact = false,
}: {
  w: Workspace;
  runId: string;
  change: (w: Workspace) => Refusable;
  openSource: (id: string, revision?: string, page?: number) => void;
  readCitation?: (runId: string, itemId: string, source: ChoiceItem["source"]) => void;
  reviewItemId?: string;
  openRun: (id: string) => void;
  exit: () => void;
  exitLabel?: string;
  leaveLabel?: string;
  glossary?: TermEntry[];
  /** Beside a page that already names the place: the question leads, and study tools fold below it. */
  compact?: boolean;
}) {
  const run = w.assessmentRuns?.find((r) => r.id === runId);
  const latest = useRef({ w, change });
  latest.current = { w, change };
  const [error, setError] = useState("");
  const [screen, setScreen] = useState<"question" | "review">("question");
  const [shortcutsEnabled, setShortcutsEnabled] = useState(readQuizShortcuts);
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
  const reviewSize = 10;
  const [initialReview] = useState(() => run ? quizReviewSelection(w, run, reviewItemId,
    rememberedCitationView(w, run, reviewItemId)) : { topic: "all", filter: "all", grouping: "topic" as const, page: 0 });
  useEffect(() => {
    if (citationReview?.runId === runId && citationReview.itemId === reviewItemId) citationReview = undefined;
    // Keep the bounded tab record for a reload of this exact return URL. Other
    // runs or ordinary result opens do not match its run/item identity.
  }, [runId, reviewItemId]);
  const [reviewPage, setReviewPage] = useState(initialReview.page);
  const [reviewFilter, updateReviewFilter] = useState(initialReview.filter);
  const [reviewTopic, updateReviewTopic] = useState(initialReview.topic);
  const [diagnosticGrouping, setDiagnosticGrouping] = useState(initialReview.grouping);
  function setReviewFilter(value: string) { updateReviewFilter(value); setReviewPage(0); }
  function setReviewTopic(value: string) { updateReviewTopic(value); setReviewPage(0); }
  const answersHeading = useRef<HTMLHeadingElement>(null);
  const [examReviewFilter, setExamReviewFilter] = useState("all");
  const [examReviewPage, setExamReviewPage] = useState(0);
  const [confirmIncomplete, setConfirmIncomplete] = useState(false);
  const confirmationHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (confirmIncomplete) confirmationHeading.current?.focus(); }, [confirmIncomplete]);
  const [reviewOpen, setReviewOpen] = useState(!!reviewItemId);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const definitionSeen = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const firstChoice = useRef<HTMLInputElement>(null);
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
  function finishTimedRun() {
    const { w, change } = latest.current;
    const open = w.assessmentRuns?.find(r => r.id === runId && r.submitted === undefined);
    if (open) change(submitRun(w, open.id));
  }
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
  useMarks(promptBox, (q && run?.highlights?.[q.id]) || [], (q && run?.underlines?.[q.id]) || [],
    `${runId}:${q?.id}:${done ? "review" : "question"}`, q ? run?.markOffsets?.[q.id] : undefined);
  const lookup = quizRunLookup(w, runId);
  const checked = (item: ChoiceItem) => !!lookup.attempts?.has(item.id);
  // Quiet the page chrome while a quiz is open (banners return when it closes).
  useEffect(() => {
    document.body.classList.add("quiz-focus");
    return () => document.body.classList.remove("quiz-focus");
  }, []);
  useEffect(() => {
    if (done) return;
    const feedback = q?.id === reviewItemId ? result.current : null;
    (feedback ?? heading.current)?.focus();
    if (!feedback) return;
    // Back from the source: the browser puts its own scroll position back after this, so bring the feedback into view once it has.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => feedback.scrollIntoView?.({ block: feedback.offsetHeight > innerHeight / 2 ? "start" : "nearest" }));
    });
    return () => cancelAnimationFrame(frame);
  }, [position, screen, done, q?.id, reviewItemId]);
  useEffect(() => {
    if (done) (reviewHeading.current ?? summary.current)?.focus();
  }, [done]);
  const csvJob = useExportJob({ cancelledMessage: "Answer review save cancelled. Nothing was saved." });
  const csvBusy = useExportBusy(csvJob);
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
    if (!run || done || !q || !shortcutsEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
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
        else setScreen("review");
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
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!run || !q)
    return (
      <section className="panel">
        <p>That quiz is no longer available.</p>
        <button onClick={exit}>{exitLabel}</button>
      </section>
    );
  const exam = run.mode === "test";
  const response = run.responses[q.id] || [];
  const attempt = lookup.attempts?.get(q.id);
  const submittedResponse = attempt ? asTyped(run, attempt) : response;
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
  const live = (itemId: string) => lookup.live.get(itemId);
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
      setTimeout(() => {
        const box = result.current;
        box?.focus();
        // Focus centres a result taller than the window, which leaves the verdict above the screen.
        if (box && box.getBoundingClientRect().top < (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0)) box.scrollIntoView?.({ block: "start" });
      }, 0);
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
    else if (progressCount < run!.items.length) setScreen("review");
    else submit();
  }
  function handleTypedEnter(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    primary();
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
    const topics = quizDiagnostics(lines);
    const objectives = quizDiagnostics(lines, "objective");
    const hasObjectives = objectives.some(group => group.id.startsWith("objective:"));
    const names = lines.some(line => line.q.objectiveId) ? assignmentNames(questionObjectiveChoices(w)) : undefined;
    const assignments = names ? quizDiagnostics(lines, "assignment", names) : [];
    const correct = graded.filter((l) => l.correct).length;
    const open = reviewOpen,
      setOpen = setReviewOpen;
    const profile = run!.profile;
    const entries = lines.map((line, index) => {
      const given = lookup.attempts?.get(line.q.id), response = given ? asTyped(run!, given) : run!.responses[line.q.id] ?? [];
      return { line, index, response, unfinished: unfinishedResponse(line.q, response, run!.mode, !!line.attemptId) };
    });
    const unfinished = entries.filter((entry) => entry.unfinished);
    const topicEntries = entries.filter(({line}) => matchesQuizDiagnostic(line.q, reviewTopic));
    const correctCount = topicEntries.filter(({line}) => !line.pending && line.correct).length;
    const helpedCount = topicEntries.filter(({line}) => !line.pending && responseHadHelp(line.assistance)).length;
    const unknownCount = topicEntries.filter(({line}) => !line.pending && line.assistance === "unknown").length;
    const reviewLines = topicEntries
      .filter(({line, response}) => matchesReviewFilter(w, run!, line, response, reviewFilter));
    const focusedPractice = open && (reviewTopic !== "all" || reviewFilter !== "all");
    const exportCsv = () =>
      csvJob.run(async (ctx) => {
        const text = answerReviewCsv(run!, reviewLines);
        ctx.saving();
        try {
          const saved = await saveFile("quiz-answer-review.csv", text, "text/csv;charset=utf-8");
          return saved === "saved"
            ? { kind: "done", message: "Answer review saved as CSV." }
            : { kind: "cancelled", message: "Answer review save cancelled. Nothing was saved." };
        } catch (e) {
          return { kind: "failed", message: `The answer review could not be saved: ${(e as Error).message}` };
        }
      });
    const practiceLines = reviewLines.map(({ line }) => line);
    const practiceCount = focusedPractice ? reviewPracticeItems(w, run!, practiceLines, reviewTopic).length : 0;
    const first = questionPageStart(reviewPage, reviewLines.length, reviewSize);
    const visible = reviewLines.slice(first, first + reviewSize);
    function turnPage(page: number) {
      setReviewPage(page);
      requestAnimationFrame(() => answersHeading.current?.focus());
    }
    return (
      <section className="quiz-summary" aria-labelledby="quiz-summary-title">
        <div className="panel">
          <span className="eyebrow">
            {exam ? "Exam submitted" : "Practice finished"}
          </span>
          <p>{run!.title}</p>
          <h2 id="quiz-summary-title" tabIndex={-1} ref={summary}>
            {graded.length ? `${correct} of ${graded.length} correct${pending ? " so far" : ""}` : "Awaiting rubric marks"}
          </h2>
          {pending > 0 && <p role="status">{pending} awaiting rubric marks</p>}
          {unfinished.length > 0 && <p className="muted">
            {unfinished.filter((entry) => entry.unfinished === "unanswered").length} unanswered ·{" "}
            {unfinished.filter((entry) => entry.unfinished === "incomplete").length} incomplete ·{" "}
            {unfinished.filter((entry) => entry.unfinished === "unchecked").length} not checked.
            {" "}The recorded score stays as submitted.
          </p>}
          {!exam && (
            <p>
              {lines.filter((l) => l.correct && l.assistance === "none").length}{" "}
              correct independently ·{" "}
              {lines.filter((l) => l.correct && responseHadHelp(l.assistance)).length}{" "}
              correct after help or reveal ·{" "}
              {lines.filter((l) => l.correct && l.assistance === "unknown").length}{" "}
              correct with independence unknown. Only independent correct answers grow a review streak.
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
          <div className="row wrap quiz-actions">
            {pending > 0 && <button className="primary" onClick={() => { setReviewTopic("all"); setReviewFilter("pending"); setOpen(true); }}>
              Mark written answers ({pending})
            </button>}
            {!focusedPractice && <button
              className={pending ? undefined : "primary"}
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
                  if (change(next) === false) return;
                  openRun(next.assessmentRuns!.at(-1)!.id);
                })
              }
            >
              Practice missed ({missed.length})
            </button>}
            <button onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? "Hide answers" : "Review answers"}
            </button>
            {unfinished.length > 0 && <button onClick={() => {
              setReviewTopic("all"); setReviewFilter("unfinished"); setOpen(true);
              requestAnimationFrame(() => answersHeading.current?.focus());
            }}>Review unfinished responses ({unfinished.length})</button>}
            <button onClick={exit}>{exitLabel}</button>
          </div>
          <QuizDiagnostics lines={lines} names={names} grouping={diagnosticGrouping} onGroupingChange={setDiagnosticGrouping} review={(topic, missedOnly) => {
            setReviewTopic(topic);
            setReviewFilter(missedOnly ? "missed" : "all");
            setOpen(true);
            requestAnimationFrame(() => answersHeading.current?.focus());
          }} />
          <ResultsByPart run={run!} lines={lines} />
          <MissesByGuide w={w} run={run!} />
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        {open && <>
          <h3 tabIndex={-1} ref={answersHeading}>Answer review</h3>
          <label>Topic, source or objective<select aria-label="Result review topic" value={reviewTopic} onChange={e => setReviewTopic(e.target.value)}>
            <option value="all">All topics and sources</option>
            <optgroup label="Saved topics and sources">{topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.label}</option>)}</optgroup>
            {assignments.length > 0 && <optgroup label="Assigned course objectives">{assignments.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}</optgroup>}
            {hasObjectives && <optgroup label="Saved learning objectives">{objectives.map((topic) => <option key={topic.id} value={topic.id}>{topic.label}</option>)}</optgroup>}
          </select></label>
          <label>Show answers<select aria-label="Result review filter" value={reviewFilter} onChange={e => setReviewFilter(e.target.value)}>
            <option value="all">All questions</option><option value="missed">Missed or unchecked</option><option value="flagged">Flagged</option><option value="starred">Starred</option><option value="notes">With my notes</option>
            <option value="correct">Correct answers ({correctCount})</option>
            <option value="helped">After help or reveal ({helpedCount})</option>
            <option value="unknown">Independence unknown ({unknownCount})</option>
            <option value="unfinished">Unanswered or unfinished</option>
            <option value="marked">With marked passages</option>
            {(pending > 0 || reviewFilter === "pending") && <option value="pending">Awaiting marks</option>}
          </select></label>
          <button type="button" disabled={!reviewLines.length} aria-disabled={csvBusy} onClick={() => !csvBusy && void exportCsv()}>Export these answers as CSV ({reviewLines.length})</button>
          <ExportStatus job={csvJob} label="answer review" onRetry={() => void exportCsv()} />
          {focusedPractice && <div className="row wrap quiz-actions">
            <button className="primary" disabled={!practiceCount} onClick={() => act(() => {
              const next = startReviewPractice(w, run!, practiceLines, reviewTopic);
              if (change(next) === false) return;
              openRun(next.assessmentRuns!.at(-1)!.id);
            })}>Practice these questions ({practiceCount})</button>
            <span className="muted">Uses current reviewed versions from these filters. Awaiting marks and unavailable questions are skipped.</span>
          </div>}
          <p role="status">{reviewLines.length > reviewSize
            ? `Answers ${first + 1}–${first + visible.length} of ${reviewLines.length}`
            : `${reviewLines.length} of ${lines.length} questions shown.`}</p>
          <QuestionPager label="Answer review pages" first={first} total={reviewLines.length} size={reviewSize} onPage={turnPage} />
          {!reviewLines.length && reviewFilter === "unfinished" && <p className="muted">No unfinished responses match these filters. Choose another topic or show all questions.</p>}
          {visible.map(({line,index,response,unfinished}) => ReviewCard(index,line,response,unfinished))}
          <QuestionPager label="Answer review pages, bottom" first={first} total={reviewLines.length} size={reviewSize} onPage={turnPage} />
        </>}
      </section>
    );
  }
  function ReviewCard(index: number, l: ReturnType<typeof runLines>[number], given: string[], unfinished?: UnfinishedResponse) {
    const item = l.q;
    return (
      <article className="panel quiz-review" key={l.q.id}>
        <h3 tabIndex={-1} ref={item.id === reviewItemId ? reviewHeading : undefined}>
          Question {index + 1} · {l.pending ? "Awaiting mark" : l.correct ? "Correct" : "Missed"}
          {unfinished ? ` · ${unfinishedLabels[unfinished]}` : ""}
          {flagged(item) ? " · Flagged" : ""}
          {live(item.id)?.meta?.starred ? " · Starred" : ""}
        </h3>
        {stillAgentChecked(item, live(item.id)) && <div className="quiz-chips"><AgentCheckedBadge /></div>}
        {!l.pending && <p className="muted small" aria-label="Response assistance">{responseAssistanceLabel(l.assistance)}</p>}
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
        <SubmittedAnswer item={item} response={given} />
        {l.pending ? (
          <PendingRubric item={item} save={(points) => act(() => {
            change(markTestRubric(latest.current.w, run!.id, item.id, points));
            setReviewFilter("all");
            requestAnimationFrame(() => summary.current?.focus());
          })} />
        ) : Rationale(item, given)}
        <SavedMarks highlights={run!.highlights?.[item.id] || []} underlines={run!.underlines?.[item.id] || []} offsets={run!.markOffsets?.[item.id]}
          save={(patch) => saveNote(item.id, patch)} />
        <NoteBox
          key={item.id}
          itemId={item.id}
          value={run!.notes?.[item.id] ?? ""}
          label="Your note"
          save={(note) => saveNote(item.id, { note })}
        />
        {SourceButton(item)}
        {!l.correct && !l.pending && transferPractice(w, item).map(group => (
          <button key={JSON.stringify([group.courseId, group.objectiveId])} onClick={() => act(() => {
            const next = startTransferPractice(latest.current.w, item, group.courseId, group.objectiveId);
            if (change(next) === false) return;
            openRun(next.assessmentRuns!.at(-1)!.id);
          })}>
            Practice a new question on {group.objectiveTitle}
          </button>
        ))}
      </article>
    );
  }
  // Tags the way Albert shows standards, plus your own record on this question.
  function Chips(item: ChoiceItem) {
    const m = item.meta;
    const mine = practiceRecord(w, item);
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
          This question as written · {mine.correct} of {mine.attempts} checks correct
        </span>
      </div>
    );
  }
  function SourceButton(item: ChoiceItem) {
    return (
      <button
        onClick={() => {
          if (readCitation) {
            if (done) rememberCitationView(runId, item.id, { topic: reviewTopic, filter: reviewFilter, grouping: diagnosticGrouping, page: reviewPage });
            readCitation(runId, item.id, item.source);
          }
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
    const written = item.format === "short-answer";
    return (
      <div className="quiz-rationale">
        {done && written && <ModelAnswer text={item.explanation} />}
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
            <strong>{written ? "Rubric points:" : "Correct answer:"}</strong>{" "}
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
        <StructuredFeedback key={item.id} item={item} response={given} />
        <EarlierChoices w={w} item={item} attemptId={done || run?.mode !== "test" ? lookup.attempts?.get(item.id)?.id : undefined} />
        {item.explanation && item.format !== "short-answer" && (
          <div className="teach-callout">
            <span className="teach-label">Teach</span>
            <Rich text={item.explanation} />
          </div>
        )}
        <LastMiss w={w} item={item} attemptId={done || run?.mode !== "test" ? lookup.attempts?.get(item.id)?.id : undefined} />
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
                  {item.format === "single-choice" || item.format === "multiple-response"
                    ? isKey(o.id)
                      ? picked ? " (correct, you selected this)" : " (correct, you did not select this)"
                      : picked ? " (incorrect, you selected this)" : " (not selected)"
                    : <>{isKey(o.id) ? " (correct)" : ""}{picked ? " (you chose this)" : ""}</>}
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
                  onKeyDown={handleTypedEnter}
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
              <ModelAnswer text={item.explanation} />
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
            ref={firstChoice}
            aria-label={`Your answer in ${unit}`}
            aria-valuetext={placed ? `${response[0]} ${unit}` : `No answer selected. Marker at ${lo} ${unit}.`}
            min={lo}
            max={hi}
            step={step}
            disabled={dis}
            value={response[0] ?? lo}
            onChange={(e) => put([e.target.value])}
            onPointerDown={(e) => {
              if (!placed) put([(e.target as HTMLInputElement).value]);
            }}
            onKeyDown={(e) => {
              if (!placed && (e.key === " " || e.key === "Home")) {
                e.preventDefault();
                put([e.currentTarget.value]);
              }
            }}
          />
          <div className="quiz-line-ends" aria-hidden="true">
            <span>{lo} {unit}</span>
            <span>{hi} {unit}</span>
          </div>
          {!dis && <p className="muted small">Use the arrow keys to move the marker, or Space to select its starting value.</p>}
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
                inputMode={item.key[2] === UNIT_CONVERSION ? "text" : "decimal"}
                aria-label="Your answer"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={dis}
                value={response[0] ?? ""}
                onChange={(e) => put(e.target.value ? [e.target.value] : [])}
                onKeyDown={handleTypedEnter}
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
              onKeyDown={handleTypedEnter}
            />
          </label>
        </div>
      );
    const options = () => {
    const cross = run!.eliminated?.[item.id] || [];
    return (
      <fieldset disabled={dis} className="quiz-options">
        <legend className="sr-only">Answer choices</legend>
        {!locked && !compact && <p className="muted small">Crossing out a choice does not change your answer; crossed-out choices remain selectable.</p>}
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
                  ref={i === 0 ? firstChoice : undefined}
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
                  onClick={() => act(() => change(setRunEliminated(latest.current.w, run!.id, item.id,
                    out ? cross.filter((x) => x !== o.id) : [...cross, o.id]))) }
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

  if (screen === "review" && !exam) {
    const firstUnchecked = run.items.findIndex(item => !checked(item));
    const remaining = run.items.length - progressCount;
    return <section className="quiz-shell" aria-label="Practice review">
      {Header()}
      <div className="panel">
        <h2 ref={heading} tabIndex={-1}>Finish this practice session?</h2>
        <p>You checked {progressCount} of {run.items.length} questions.
          {remaining > 0 && ` Finishing now leaves ${remaining} ${remaining === 1 ? "question" : "questions"} unchecked. Unchecked questions count as missed in this result. Only checked answers enter your practice history.`}</p>
        <div className="row wrap">
          {firstUnchecked >= 0 && <button className="primary" onClick={() => go(firstUnchecked)}>Return to first unchecked question</button>}
          <button onClick={submit}>Finish practice now</button>
        </div>
        {error && <p role="alert" className="error">{error}</p>}
      </div>
    </section>;
  }

  // ---- review screen (exam mode) ----
  if (screen === "review") {
    const { questions, filtered, first, size, visible } = examReviewQuestions(run, examReviewFilter, examReviewPage);
    const blank = questions.filter(q => q.status === "unanswered").length;
    const partial = questions.filter(q => q.status === "incomplete").length;
    const unanswered = blank + partial;
    const flaggedCount = questions.filter(q => q.flagged).length;
    const pageControl = (bottom = false) => <QuestionPager label={bottom ? "Exam review question pages, bottom" : "Exam review question pages"}
      first={first} total={filtered.length} size={size} onPage={page => {
        setExamReviewPage(page);
        requestAnimationFrame(() => heading.current?.focus());
      }} />;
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
            <>
            <label>Show questions
              <select aria-label="Exam review questions" value={examReviewFilter} onChange={e => { setExamReviewFilter(e.target.value); setExamReviewPage(0); }}>
                <option value="all">All questions ({questions.length})</option>
                <option value="flagged">Flagged ({flaggedCount})</option>
                <option value="unanswered">Unanswered ({blank})</option>
                <option value="incomplete">Partly answered ({partial})</option>
              </select>
            </label>
            {!filtered.length ? <p className="muted" role="status">No questions match. Choose another group to continue reviewing.</p> :
              <p className="muted" role="status">Showing matches {first + 1}–{Math.min(first + size, filtered.length)} of {filtered.length}. Question numbers keep their original order.</p>}
            {pageControl()}
            <ol className="quiz-grid" aria-label="Questions">
              {visible.map(({item, index: i, status, flagged: isFlagged}) => (
                <li key={item.id}>
                  <button
                    className={
                      (status === "answered" ? "answered " : "") +
                      (isFlagged ? "flagged" : "")
                    }
                    aria-label={`Question ${i + 1}: ${status}${isFlagged ? ", flagged" : ""}`}
                    onClick={() => go(i)}
                  >
                    {i + 1}
                    {flagged(item) && <Flag size={12} aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ol>
            {pageControl(true)}
            </>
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
    return (
      <header className="quiz-header">
        <div className="workspace-toolbar">
          {!compact && <div className="workspace-context">
            <h1 className="study-title">{run!.title}</h1>
            <p className="workspace-detail">
              {exam ? "Test · answers after you submit" : "Practice · answer shown after each check"}
            </p>
          </div>}
          <div className="workspace-toolbar-actions">
            {(!compact || run!.deadline) && <QuizClock started={run!.started} deadline={run!.deadline} expire={finishTimedRun} announce={setAnnounce} />}
            <button className="quiet" onClick={exit} aria-label={leaveLabel ?? "Leave this quiz"}
              data-tip={run!.deadline ? "Your answers are saved. The exam clock keeps running while you are away." : undefined}>
              {leaveLabel ? <ArrowLeft size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />} {leaveLabel ?? "Leave"}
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
  const star = live(q.id) && (
    <button
      aria-pressed={!!live(q.id)?.meta?.starred}
      className={live(q.id)?.meta?.starred ? "flag-on" : ""}
      onClick={toggleStar}
    >
      <Star size={15} aria-hidden="true" />{" "}
      {live(q.id)?.meta?.starred ? "Starred" : "Star"}
    </button>
  );
  const marks = <QuizMarkControls key={`marks:${q.id}`} owner={`${run.id}:${q.id}`} container={promptBox}
    highlights={run.highlights?.[q.id] || []} underlines={run.underlines?.[q.id] || []}
    offsets={run.markOffsets?.[q.id]}
    save={(patch) => saveNote(q.id, patch)} error={setError} />;
  const note = <NoteBox
    key={q.id}
    itemId={q.id}
    value={run.notes?.[q.id] ?? ""}
    save={(text) => saveNote(q.id, { note: text })}
  />;
  const shortcuts = <QuizShortcuts enabled={shortcutsEnabled} change={enabled => {
    setShortcutsEnabled(enabled); writeQuizShortcuts(enabled);
  }} keys={FORMATS[q.format].keys} exam={exam} forward={run.nav === "forward"} />;
  return (
    <section className={"quiz-shell" + (compact ? " compact" : "")} aria-label="Quiz">
      {Header()}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!compact && run.nav !== "forward" && <QuizNavigator key={run.id} run={run} position={position} progressCount={progressCount}
        answered={answered} checked={checked} go={go} />}
      <article className="panel quiz-card">
        <div className="row between wrap">
          <span className="row wrap">
            <span className="badge">
              {q.format === "single-choice" &&
              q.options.length === 2 &&
              q.options.every((o) => /^(true|false)$/i.test(o.text.trim()))
                ? "True or false"
                : FORMAT_LABEL[q.format]}{" "}
              · {wanted(q)}
            </span>
            {stillAgentChecked(q, live(q.id)) && <AgentCheckedBadge />}
          </span>
          <span className="row">
            {!compact && star}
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
        {!!run.profile?.parts?.length && <PartBar run={run} itemId={q.id} go={go} />}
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
        {!exam && !isChecked && <MedicalTerms key={q.id} entries={glossary} openSource={openSource} text={[q.case?.text || "", q.prompt].join(" ")} onOpen={(term) => {
          const key = q.id + ":" + term;
          if (definitionSeen.current.has(key)) return;
          definitionSeen.current.add(key);
          act(() => change(discloseDefinition(w, run.id, q.id, term)));
        }} />}
        {q.calculator && <QuizCalculator key={`calculator:${q.id}`} permission={q.calculator} />}
        {!compact && marks}
        {Answer()}
        {!locked && (q.format === "single-choice" || q.format === "number-line") && (
          <button type="button" className="quiet" disabled={!response.length} onClick={() => put([], () => {
            firstChoice.current?.focus();
            setAnnounce("Answer cleared.");
          })}>Clear answer</button>
        )}
        {!compact && <details className="quiz-notes" open={!!run.notes?.[q.id]}>
          <summary>Note on this question</summary>
          {note}
        </details>}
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
                const a = attempt;
                return `${a?.correct ? "✓ Correct" : "✗ Not correct"} · ${
                  responseAssistanceLabel(a?.assistance)
                }`;
              })()}
            </h3>
            <SubmittedAnswer item={q} response={submittedResponse} />
            {Rationale(q, submittedResponse)}
            {Chips(q)}
            {SourceButton(q)}
            <PracticeNext w={w} run={run} position={position} go={go} />
          </div>
        )}
        {compact && <details className="quiz-notes quiz-tools" open={!!run.notes?.[q.id]}>
          <summary>Star, mark or note this question</summary>
          {star}
          {marks}
          {note}
          {shortcuts}
        </details>}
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
        {!exam && !isChecked && run.nav !== "forward" && <button onClick={() => last ? setScreen("review") : go(position + 1)}>
          {last ? "Review practice" : "Skip for now"}
        </button>}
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
      {!compact && shortcuts}
    </section>
  );
}
