import type { Refusable } from "./useWorkspace";
import { draftFormats } from "./formats";
import { activeTest, MENTAL_ACTIONS, NREMT_DOMAINS } from "./assessment";
import { lintItems } from "./emt";
import StructuredDraftEditor from "./StructuredDraftEditor";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  actions,
  acceptArtifact,
  buildPayload,
  configuration,
  makeArtifact,
  parseDraft,
  requestGeneration,
  retrieve,
  route,
  utf8Bytes,
  checkRequestSize,
  discardedDraftCards,
  statusAfterEdit,
} from "./ai";
import {
  type AIAction,
  type AIArtifact,
  type ContextItem,
  type Workspace,
} from "./model";
import { Modal, Rich } from "./ui";
import { download } from "./storage";
import { primitives } from "./primitives";
import { coursesNotedNoAI, noAIReminder } from "./ai-reminder";
import { AINotice, aiNoticeSeen, markAINoticeSeen } from "./ai-notice";
import { StudySheetView } from "./StudySheetView";
import type { StudySheet } from "./study-sheet";
import {
  organizationContext,
  parseNoteOrganization,
} from "./note-organization";

export default function AIWorkspace({
  w,
  change,
  seed = [],
  initialArtifact = "",
  initialChapter = "",
  initialRequest = "",
  initialAction,
  initialFormat = "both",
  initialTarget = "course",
  openSource,
  openSet,
  openCourse,
  openQuestions,
  openSettings,
  withAI = (run) => run(),
  saveArtifact,
}: {
  w: Workspace;
  change: (w: Workspace) => Refusable;
  saveArtifact: (a: AIArtifact) => void;
  seed?: ContextItem[];
  initialArtifact?: string;
  initialChapter?: string;
  initialRequest?: string;
  initialAction?: AIAction;
  initialFormat?: string;
  initialTarget?: "course" | "nremt-emt";
  openSource: (id: string, revision?: string, page?: number) => void;
  openSet: (id: string) => void;
  openCourse: (id: string) => void;
  openQuestions: (id: string) => void;
  openSettings: () => void;
  /** Runs the action, after the "Use AI" notice when AI is off. */
  withAI?: (run: () => void) => void;
}) {
  const [query, setQuery] = useState(seed[0]?.title || ""),
    [selected, setSelected] = useState<ContextItem[]>(seed),
    [action, setAction] = useState<AIAction>(
      initialAction ?? (initialChapter || initialRequest ? "assessment" : seed.some((c) => c.kind === "note") &&
        seed.every((c) => c.kind === "note" || c.kind === "course")
        ? "organize-notes"
        : "explain"),
    ),
    [request, setRequest] = useState(initialRequest),
    [localOnly, setLocalOnly] = useState(false),
    [mode, setMode] = useState<
      "learning" | "practice" | "review" | "research" | "assessment"
    >("learning"),
    [preview, setPreview] = useState<ReturnType<typeof prepare> | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [approvedOffDevice, setApprovedOffDevice] = useState(false),
    [discardAck, setDiscardAck] = useState(""),
    [artifactId, setArtifactId] = useState(initialArtifact);
  const [questionCount, setQuestionCount] = useState(5);
  const [questionFormat, setQuestionFormat] = useState(initialFormat);
  const [assessmentTarget, setAssessmentTarget] = useState(initialTarget);
  const [cellDomain, setCellDomain] = useState("");
  const [cellChapter, setCellChapter] = useState(initialChapter);
  const [cellAction, setCellAction] = useState("");
  const config = configuration(w),
    latest = useRef(w),
    alive = useRef(true),
    controller = useRef<AbortController | null>(null);
  latest.current = w;
  useEffect(() => {
    alive.current = true;
    // The button that opened this page is gone with its page, so the keyboard starts here.
    if (document.activeElement === document.body)
      document.getElementById("main-content")?.focus({ preventScroll: true });
    return () => {
      // A request the learner already approved keeps running after the view unmounts, so
      // a completed (possibly billed) generation is still saved below.
      alive.current = false;
    };
  }, []);
  const results = retrieve(w, query);
  const attempts: ContextItem[] = [
    ...w.sessions.flatMap((s) =>
      s.attempts
        .filter((a) => a.correct === false)
        .map((a) => ({
          kind: "attempt" as const,
          id: a.id,
          title: "Missed: " + a.prompt,
          text: JSON.stringify({
            prompt: a.prompt,
            response: a.response,
            expected: a.expected,
            originalCorrect: a.correct,
            override: a.override,
            time: a.time,
          }),
          sourceId: a.sourceId,
        })),
    ),
    ...w.evidence
      .filter((e) => e.feedback !== "Draft")
      .map((e) => ({
        kind: "attempt" as const,
        id: e.id,
        title: "Response: " + (e.prompt || e.objectiveId),
        text: JSON.stringify(e),
        revision: e.sourceRevision,
      })),
  ].slice(-12);
  function add(item: ContextItem) {
    if (
      !selected.some(
        (c) => c.kind === item.kind && c.id === item.id && c.text === item.text,
      )
    )
      setSelected([...selected, item]);
  }
  const [gotNotice, setGotNotice] = useState(false);
  const noted = useMemo(() => coursesNotedNoAI(w, selected), [w, selected]);
  const reminder = noAIReminder(noted);
  // "Use it anyway" covers this selection and these courses only, and is never saved.
  const reminded = JSON.stringify([noted.map((c) => c.id), selected.map((c) => [c.kind, c.id, c.text])]);
  const [usedAnyway, setUsedAnyway] = useState("");
  const askFirst = !!reminder && usedAnyway !== reminded;
  function prepare() {
    if (activeTest(w))
      throw new Error(
        "AI assistance is unavailable during the active test. Submit first.",
      );
    const scopedRequest =
      action === "assessment"
        ? `${request}\n[Lumen-formats:${questionFormat === "both" ? "single-choice,multiple-response" : questionFormat}]${assessmentTarget === "nremt-emt" ? " [Lumen-target:nremt-emt] For NREMT EMT, single-choice items have exactly four options; multiple-response items use two correct out of five or three correct out of six. Do not use typed responses as NREMT items." : ""}\nGenerate ${questionCount} questions. Formats: ${questionFormat}.${
            cellDomain || cellChapter || cellAction
              ? ` Blueprint cell: ${[
                  cellDomain && "NREMT domain " + cellDomain,
                  cellChapter && "AAOS chapter " + cellChapter,
                  cellAction && "mental action " + cellAction,
                ]
                  .filter(Boolean)
                  .join(
                    ", ",
                  )}. Ground every question only in the selected passage.`
              : ""
          }`
        : request;
    if (!selected.length)
      throw new Error("Select a passage or saved object first.");
    if (action === "annotate") {
      const [source] = selected;
      const saved = w.sources.find((item) => item.id === source.id)?.revisions.find((r) => r.id === source.revision);
      if (selected.length !== 1 || source.kind !== "source" || !saved ||
          (saved.extraction?.pages && !saved.extraction.pages.some((p) => p.number === source.sourcePage)))
        throw new Error("Open one saved passage in Sources & notes and use Draft annotations from its reading view.");
    }
    const scopedContext =
      action === "organize-notes" ? organizationContext(w, selected) : selected;
    const size = utf8Bytes(
      JSON.stringify({
        request: scopedRequest,
        context: scopedContext,
      }),
    );
    const initial = route(config, action, size, localOnly, navigator.onLine);
    const payload = buildPayload(
      initial.provider,
      action,
      scopedContext,
      scopedRequest,
      config.style,
      mode,
    );
    const chosen = route(
      config,
      action,
      utf8Bytes(JSON.stringify(payload)),
      localOnly,
      navigator.onLine,
    );
    const finalPayload = buildPayload(
      chosen.provider,
      action,
      scopedContext,
      scopedRequest,
      config.style,
      mode,
    );
    checkRequestSize(chosen.provider, JSON.stringify(finalPayload));
    return {
      ...chosen,
      payload: finalPayload,
      context: structuredClone(scopedContext),
      request: scopedRequest,
      action,
    };
  }
  function openPreview() {
    try {
      setError("");
      setPreview(prepare());
      setApprovedOffDevice(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function generate() {
    if (!preview || busy) return;
    if (!latest.current.preferences.aiEnabled || activeTest(latest.current))
      return setError("AI assistance is unavailable. Close the preview and check Settings or the active test.");
    if (preview.needsApproval && !approvedOffDevice) return;
    const approved = preview;
    setBusy(true);
    setError("");
    const pending = new AbortController();
    controller.current = pending;
    const timer = setTimeout(
      () =>
        pending.abort(
          new Error(
            "Model request timed out. Adjust its timeout in Settings or reduce context.",
          ),
        ),
      (approved.provider.timeoutSeconds || 60) * 1000,
    );
    try {
      const body = await requestGeneration(
        approved.provider,
        approved.payload,
        pending.signal,
      );
      pending.signal.throwIfAborted();
      const a = makeArtifact(
        approved.provider,
        approved.action,
        approved.context,
        approved.request,
        body,
        JSON.stringify(approved.payload),
      );
      // Preserve text even if structured validation fails. Learner can repair the draft.
      // Appends to the current workspace, so edits made while the request ran survive.
      saveArtifact(a);
      if (alive.current) {
        setArtifactId(a.id);
        setPreview(null);
      }
    } catch (e) {
      if (alive.current)
        setError(
          (e as Error).message +
            " Your selection and saved work are preserved.",
        );
    } finally {
      clearTimeout(timer);
      if (alive.current) setBusy(false);
      controller.current = null;
    }
  }
  const artifact = (w.artifacts || []).find((a) => a.id === artifactId);
  function updateArtifact(a: AIArtifact) {
    change({
      ...w,
      artifacts: (w.artifacts || []).map((x) => (x.id === a.id ? a : x)),
    });
  }
  const stale = (a: AIArtifact) =>
    a.context.some(
      (c) =>
        c.kind === "source" &&
        w.sources.find((s) => s.id === c.id)?.current !== c.revision,
    );
  const gaps = w.courses
    .flatMap((c) =>
      c.objectives.flatMap((o) => {
        const evidence = w.evidence.filter(
          (e) => e.objectiveId === o.id && e.feedback !== "Draft",
        );
        return [
          !w.sources.some((s) => s.id === o.sourceId)
            ? "Source unavailable"
            : null,
          !w.sets.some((s) => s.id === o.setId && s.cards.length)
            ? "No linked practice"
            : null,
          !evidence.length ? "No production evidence" : null,
          evidence.length &&
          !evidence.some(
            (e) =>
              e.correct === true &&
              evidence.some(
                (prior) =>
                  prior.correct === true &&
                  prior.time < e.time &&
                  prior.reviewDue !== undefined &&
                  prior.reviewDue <= e.time,
              ),
          )
            ? "No checked retrieval after a scheduled delay"
            : null,
        ]
          .filter(Boolean)
          .map((g) => ({
            title: c.title + " · " + o.title,
            reason: g,
            courseId: c.id,
            key: o.id + ":" + g,
          }));
      }),
    )
    .filter((g) => !config.dismissedRecommendations?.includes(g.key));
  return (
    <>
      <div className="page-top">
        <h1>Learning studio</h1>
        <p>
          Find what you already own, select a small context, and review what a
          model proposes.
        </p>
      </div>
      {!w.preferences.aiEnabled && <section className="panel" aria-label="AI setup">
        <h2>AI is off</h2>
        <p>Pick some material and press Preview request. Lumen tells you what using AI involves, then turns it on if you accept. Your saved drafts stay open to you either way.</p>
        <button onClick={openSettings}>Set up a model</button>
      </section>}
      {w.preferences.aiEnabled && !gotNotice && !aiNoticeSeen() && <section className="panel" aria-label="About using AI">
        <h2>AI is on</h2>
        <p>You already set this up, so nothing changes. Here is what using it involves.</p>
        <AINotice w={w} />
        <div className="row wrap">
          <button onClick={() => { markAINoticeSeen(); setGotNotice(true); }}>Got it</button>
          <button className="quiet" onClick={openSettings}>Open AI settings</button>
        </div>
      </section>}
      <div className="ai-layout">
        <section className="panel">
          <h2>1 · Find and select</h2>
          <label>
            Search your saved material
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Concept, source, note or objective"
            />
          </label>
          <p className="muted small">
            Local keyword search. Only saved Lumen sources, notes, sets and
            objectives are searched. No folder or web access.
          </p>
          {!query && <div className="panel">
            <h3>Start with saved material</h3>
            <p>Choose a source to find passages. Nothing is included in a request until you select it.</p>
            {w.sources.slice(-3).map((s) => <button key={s.id} onClick={() => setQuery(s.title)}>{s.title}</button>)}
            {!w.sources.length && <p>Add a source in Sources & notes, or select a saved note.</p>}
          </div>}
          <div className="preview-list">
            {results.map((c, i) => (
              <article className="panel" key={c.kind + c.id + i}>
                <span className="badge">
                  {c.kind}
                  {c.kind === "note" &&
                  w.notes.find((n) => n.id === c.id)?.authorship === "AI draft"
                    ? " · AI material"
                    : ""}
                </span>
                <h3>{c.title}</h3>
                <p>{c.text.slice(0, 220)}</p>
                <button onClick={() => add(c)}>
                  Include this {c.kind === "source" ? "passage" : c.kind}
                </button>
              </article>
            ))}
          </div>
          {query && !results.length && (
            <p>
              No matching saved work. Import or author material before
              generating.
            </p>
          )}
          <details>
            <summary>Include previous attempts ({attempts.length})</summary>
            <p>
              Responses and expected answers are included only when selected
              below.
            </p>
            {attempts.map((c) => (
              <button key={c.id} onClick={() => add(c)}>
                {c.title}
              </button>
            ))}
          </details>
          <details>
            <summary>Include explicit learning preferences</summary>
            {config.memory
              .filter((m) => m.text.trim())
              .map((m) => (
                <button
                  key={m.id}
                  onClick={() =>
                    add({
                      kind: "preference",
                      id: m.id,
                      title: "Learner preference",
                      text: m.text,
                    })
                  }
                >
                  {m.text}
                </button>
              ))}
          </details>
        </section>
        <section className="panel">
          <h2>2 · Inspect context and action</h2>
          <p className="muted small">
            {action === "organize-notes"
              ? "Organization uses complete saved notes and selected course descriptions. These read-only snapshots are shown below and in the request preview. Other selected material is excluded. Edit a note in the library before preparing a fresh request."
              : "Personal notes, related sources and previous mistakes are excluded until you select them. Edit the passage below to use only the part you need."}
          </p>
          {selected.map((c, i) =>
            action === "organize-notes" &&
            c.kind !== "note" &&
            c.kind !== "course" ? null : (
              <div className="panel" key={i}>
                <span className="badge">
                  {c.kind} · {c.title}
                </span>
                <label>
                  {action === "organize-notes"
                    ? "Complete saved context (read only)"
                    : "Selected context"}
                  <textarea
                    readOnly={action === "organize-notes"}
                    value={
                      action === "organize-notes"
                        ? c.kind === "note"
                          ? (w.notes.find((n) => n.id === c.id)?.body ??
                            "Selected note is missing.")
                          : (w.courses.find((course) => course.id === c.id)
                              ?.description ?? "Selected course is missing.")
                        : c.text
                    }
                    onChange={(e) =>
                      setSelected(
                        selected.map((x, j) =>
                          j === i ? { ...x, text: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                {c.revision && (
                  <p className="muted small">Revision {c.revision}</p>
                )}
                <button
                  onClick={() =>
                    setSelected(selected.filter((_, j) => j !== i))
                  }
                >
                  Remove from context
                </button>
              </div>
            ),
          )}
          {action !== "organize-notes" && (
            <div className="row wrap">
              <button
                onClick={() =>
                  setSelected(selected.filter((c) => c.kind === "source"))
                }
              >
                Use passages only
              </button>
              <button
                onClick={() =>
                  setSelected(selected.filter((c) => c.kind !== "note"))
                }
              >
                Do not use personal notes
              </button>
            </div>
          )}
          <label>
            Learning action
            <select
              aria-label="Learning action"
              value={action}
              onChange={(e) => setAction(e.target.value as AIAction)}
            >
              {Object.entries(actions).map(([k, a]) => (
                <option value={k} key={k}>
                  {a.title}
                </option>
              ))}
            </select>
          </label>
          {action === "organize-notes" && (
            <div className="panel">
              <p>
                Select saved notes above, then choose courses the proposal may
                use. The request preview includes complete note text. Acceptance
                adds only course links and topic tags; your original text and
                source links stay intact.
              </p>
              {w.courses.map((course) => (
                <label className="check" key={course.id}>
                  <input
                    type="checkbox"
                    checked={selected.some(
                      (c) => c.kind === "course" && c.id === course.id,
                    )}
                    onChange={(e) =>
                      e.target.checked
                        ? add({
                            kind: "course",
                            id: course.id,
                            title: course.title,
                            text: course.description,
                          })
                        : setSelected(
                            selected.filter(
                              (c) => c.kind !== "course" || c.id !== course.id,
                            ),
                          )
                    }
                  />
                  {course.title}
                </label>
              ))}
            </div>
          )}
          {action === "assessment" && (
            <div className="panel">
              <label>
                Generation count
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={questionCount}
                  onChange={(e) =>
                    setQuestionCount(
                      Math.min(20, Math.max(1, Number(e.target.value))),
                    )
                  }
                />
              </label>
              <label>
                Assessment target
                <select aria-label="Assessment target" value={assessmentTarget} onChange={(e) => {
                  const target = e.target.value as "course" | "nremt-emt";
                  setAssessmentTarget(target);
                  if (target === "nremt-emt" && draftFormats().some((f) => f.value === questionFormat && !f.nremt)) setQuestionFormat("category-sort");
                }}>
                  <option value="course">Course practice or unconfirmed target</option>
                  <option value="nremt-emt">NREMT EMT (verified target)</option>
                </select>
              </label>
              <p className="muted small">Choose the certification target only when it matches your current exam. Course format and coverage remain subject to instructor materials.</p>
              <label>
                Generated formats
                <select
                  aria-label="Generated formats"
                  value={questionFormat}
                  onChange={(e) => setQuestionFormat(e.target.value)}
                >
                  <option value="both">Both choice formats</option>
                  {draftFormats().map((f) => (
                    <option key={f.value} value={f.value} disabled={assessmentTarget === "nremt-emt" && !f.nremt}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              <details open={!!initialChapter}>
                <summary>EMT blueprint tags (optional)</summary>
              <label>
                Blueprint domain (optional)
                <select
                  aria-label="Blueprint domain"
                  value={cellDomain}
                  onChange={(e) => setCellDomain(e.target.value)}
                >
                  <option value="">Not specified</option>
                  {NREMT_DOMAINS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                AAOS chapter (optional)
                <input
                  type="number"
                  min="1"
                  max="99"
                  aria-label="Blueprint chapter"
                  value={cellChapter}
                  onChange={(e) => setCellChapter(e.target.value)}
                />
              </label>
              <label>
                Mental action (optional)
                <select
                  aria-label="Blueprint mental action"
                  value={cellAction}
                  onChange={(e) => setCellAction(e.target.value)}
                >
                  <option value="">Not specified</option>
                  {MENTAL_ACTIONS.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              </details>
              <p>
                Generation scope is the selected passages below. Review every
                key and rationale before acceptance.
              </p>
            </div>
          )}
          <label>
            Learning context
            <select
              aria-label="Learning context"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as typeof mode);
                setError("");
              }}
            >
              {["learning", "practice", "review", "research", "assessment"].map(
                (m) => (
                  <option key={m}>{m}</option>
                ),
              )}
            </select>
          </label>
          <label>
            Your request
            <textarea
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              placeholder="What would help you learn?"
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={localOnly}
              onChange={(e) => setLocalOnly(e.target.checked)}
            />
            Process on this device only
          </label>
          <p>
            Teaching style: {config.style}.{" "}
            {mode === "assessment"
              ? "AI assistance is restricted during assessment."
              : "Generated feedback remains advisory."}
          </p>
          <div className="row ai-send">
            <button
              className="primary"
              onClick={() => withAI(() => {
                setUsedAnyway(reminded);
                openPreview();
              })}
            >
              {askFirst ? "Use it anyway" : "Preview request"}
            </button>
            <p role="status">{reminder}</p>
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {error.startsWith("No permitted model") && (
            <button onClick={openSettings}>Open AI settings</button>
          )}
        </section>
      </div>
      <section className="panel">
        <h2>Your saved AI drafts</h2>
        <p>
          Generated drafts are kept here and included in backups. Review and
          accept to create learner-owned notes, study sets or courses.
          Acceptance never creates learning evidence.
        </p>
        <div className="source-grid">
          {(w.artifacts || []).map((a) => (
            <button
              className="panel note-card"
              key={a.id}
              onClick={() => setArtifactId(a.id)}
            >
              <span className="badge">{a.status}</span>
              <h3>{a.title}</h3>
              <p>{a.body.slice(0, 140)}</p>
              <small>
                {a.provider.name} · {new Date(a.created).toLocaleString()}
                {stale(a) ? " · source changed or missing" : ""}
              </small>
            </button>
          ))}
        </div>
      </section>
      <details className="panel">
        <summary>Evidence-backed course gaps ({gaps.length})</summary>
        <p>
          These checks inspect linked material and recorded attempts, without
          AI. They are recommendations, not course changes.
        </p>
        {gaps.map((g, i) => (
          <p key={i}>
            {g.title}: {g.reason}.{" "}
            <button onClick={() => openCourse(g.courseId)}>
              Inspect course
            </button>{" "}
            <button
              onClick={() =>
                change({
                  ...w,
                  ai: {
                    ...config,
                    dismissedRecommendations: [
                      ...(config.dismissedRecommendations || []),
                      g.key,
                    ],
                  },
                })
              }
            >
              Dismiss recommendation
            </button>
          </p>
        ))}
        {!!config.dismissedRecommendations?.length && (
          <button
            onClick={() =>
              change({ ...w, ai: { ...config, dismissedRecommendations: [] } })
            }
          >
            Restore dismissed recommendations
          </button>
        )}
      </details>
      <details className="panel">
        <summary>Supported practice formats</summary>
        {primitives.map((p) => (
          <article key={p.kind}>
            <h3>{p.title}</h3>
            <p>
              {p.input}. Answers: {p.grading}.
            </p>
          </article>
        ))}
        <p>
          Cards and the six direct study modes remain available in Study sets.
        </p>
      </details>
      {preview && (
        <Modal
          title="Review context before sending"
          close={() => {
            if (!busy) setPreview(null);
          }}
        >
          <p>{preview.reason}</p>
          <p>
            <b>Destination:</b> {preview.provider.endpoint}
            <br />
            <b>Processing:</b> {preview.provider.locality} ·{" "}
            {preview.provider.model}
          </p>
          {preview.provider.locality !== "device" && (
            <p className="warning">
              The selected material leaves this device. External models may
              charge for this request. Sending approves this request only.
            </p>
          )}
          {preview.needsApproval && (
            <label className="check">
              <input
                type="checkbox"
                checked={approvedOffDevice}
                onChange={(e) => setApprovedOffDevice(e.target.checked)}
              />
              Your routing policy asks first. I approve sending this request to{" "}
              {preview.provider.name} ({preview.provider.locality}).
            </label>
          )}
          <pre className="context-preview">
            {JSON.stringify(preview.payload, null, 2)}
          </pre>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="row ai-send">
            <button
              className="primary"
              disabled={busy || (preview.needsApproval && !approvedOffDevice)}
              onClick={() => {
                setUsedAnyway(reminded);
                void generate();
              }}
            >
              {busy ? "Generating…" : askFirst ? "Use it anyway and send" : "Send this request"}
            </button>
            {busy && (
              <button onClick={() => controller.current?.abort()}>
                Cancel request
              </button>
            )}
            <p role="status">{reminder}</p>
          </div>
        </Modal>
      )}
      {artifact && (
        <Modal
          title="Review generated material"
          close={() => {
            setArtifactId("");
            setError("");
          }}
        >
          <span className="badge">{artifact.status}</span>
          <p>
            {artifact.provider.name} · {artifact.provider.model} ·{" "}
            {artifact.provider.locality} ·{" "}
            {new Date(artifact.created).toLocaleString()}
          </p>
          <p className="muted">
            Model claims and citations are unverified. Your review is separate
            from deterministic grading and learning evidence.
          </p>
          {stale(artifact) && (
            <p className="warning">
              A selected source changed or is missing. The exact selected
              revision and context are preserved below.
            </p>
          )}
          <label>
            Artifact title
            <input
              value={artifact.title}
              onChange={(e) =>
                updateArtifact({
                  ...artifact,
                  title: e.target.value,
                  updated: Date.now(),
                  status: statusAfterEdit(artifact.status),
                })
              }
            />
          </label>
          <StructuredDraftEditor
            artifact={artifact}
            edit={(body) =>
              updateArtifact({
                ...artifact,
                body,
                status: statusAfterEdit(artifact.status),
                updated: Date.now(),
              })
            }
          />
          <label>
            Editable draft
            <textarea
              className="note-editor"
              value={artifact.body}
              onChange={(e) =>
                updateArtifact({
                  ...artifact,
                  body: e.target.value,
                  status: statusAfterEdit(artifact.status),
                  updated: Date.now(),
                })
              }
            />
          </label>
          {["course", "practice", "assessment", "organize-notes", "study-sheet", "annotate"].includes(
            artifact.action,
          ) ? (
            <button
              onClick={() => {
                try {
                  parseDraft(artifact);
                  setError(
                    "Draft conforms to supported schemas. Source claims still need your review.",
                  );
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Validate generated objects
            </button>
          ) : (
            <Rich text={artifact.body} />
          )}
          {artifact.action === "study-sheet" &&
            (() => {
              try {
                const draft = parseDraft(artifact);
                return draft.type === "study-sheet" ? <StudySheetView sheet={draft.sheet} /> : null;
              } catch (e) {
                return <p role="alert" className="error">{(e as Error).message}</p>;
              }
            })()}
          {artifact.action === "organize-notes" &&
            (() => {
              try {
                const draft = parseNoteOrganization(artifact);
                return (
                  <section className="panel">
                    <h3>Proposed note organization</h3>
                    <p>
                      Apply adds the listed links and tags to existing notes. It
                      creates no notes or courses.
                    </p>
                    {draft.proposals.map((p) => (
                      <article key={p.noteId}>
                        <h4>
                          {
                            artifact.context.find(
                              (c) => c.kind === "note" && c.id === p.noteId,
                            )?.title
                          }
                        </h4>
                        <p>
                          Courses:{" "}
                          {p.courseIds
                            .map(
                              (id) =>
                                artifact.context.find(
                                  (c) => c.kind === "course" && c.id === id,
                                )?.title,
                            )
                            .join(", ") || "No additions"}
                        </p>
                        <p>
                          Topics:{" "}
                          {p.tags.map((t) => "#" + t).join(" ") ||
                            "No additions"}
                        </p>
                        <p>{p.reason}</p>
                      </article>
                    ))}
                  </section>
                );
              } catch (e) {
                return <p role="alert">{(e as Error).message}</p>;
              }
            })()}
          {artifact.action === "assessment" &&
            (() => {
              try {
                const d = parseDraft(artifact);
                if (d.type !== "assessment") return null;
                const found = lintItems(d.items);
                return (
                  <div className="panel" role="note">
                    <h4>Draft status and advisory checks</h4>
                    <p className="muted">
                      Every generated question arrives as a draft with an
                      agent-written key. Accepting puts them in an authoring
                      draft; you confirm each key against its passage there.
                    </p>
                    {found.length ? (
                      <ul>
                        {found.map((f, i) => (
                          <li key={i}>{f.message}</li>
                        ))}
                      </ul>
                    ) : (
                      <p>No advisory findings.</p>
                    )}
                  </div>
                );
              } catch {
                return null;
              }
            })()}
          <details>
            <summary>Exact context and generation history</summary>
            <pre className="context-preview">
              {JSON.stringify(
                {
                  request: artifact.request,
                  context: artifact.context,
                  original: artifact.original,
                  outboundRequest: artifact.outboundRequest,
                  versions: artifact.versions,
                },
                null,
                2,
              )}
            </pre>
            {artifact.context
              .filter((c) => c.kind === "source")
              .map((c, i) => (
                <button
                  key={i}
                  onClick={() => {
                    setArtifactId("");
                    openSource(c.id, c.revision, c.sourcePage);
                  }}
                >
                  Open source: {c.title}
                </button>
              ))}
          </details>
          {error && (
            <p role="status" className="warning">
              {error}
            </p>
          )}
          {discardedDraftCards(artifact) > 0 && (
            <label className="check warning">
              <input
                type="checkbox"
                checked={discardAck === artifact.id + artifact.updated}
                onChange={(e) =>
                  setDiscardAck(
                    e.target.checked ? artifact.id + artifact.updated : "",
                  )
                }
              />
              {discardedDraftCards(artifact)} drafted card(s) belong to
              objectives that reuse an existing set. Accepting links the
              existing set and discards those drafted cards.
            </label>
          )}
          <div className="row wrap">
            <button
              disabled={
                artifact.status === "accepted" || !!artifact.targetIds.length
              }
              onClick={() => {
                try {
                  if (
                    [
                      "course",
                      "practice",
                      "assessment",
                      "organize-notes",
                      "study-sheet",
                      "annotate",
                    ].includes(artifact.action)
                  )
                    parseDraft(artifact);
                  updateArtifact({
                    ...artifact,
                    status: "reviewed",
                    updated: Date.now(),
                  });
                  setError("");
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Mark reviewed
            </button>
            <button
              className="primary"
              disabled={
                artifact.status !== "reviewed" ||
                !!artifact.targetIds.length ||
                (discardedDraftCards(artifact) > 0 &&
                  discardAck !== artifact.id + artifact.updated)
              }
              onClick={() => {
                try {
                  if (change(acceptArtifact(w, artifact)) === false) return;
                  setError(
                    artifact.action === "organize-notes"
                      ? "Organization applied to the existing notes. Original text is kept in note history."
                      : artifact.action === "study-sheet"
                        ? "Kept as a study sheet in this artifact. It creates no cards or learning evidence."
                        : artifact.action === "annotate"
                          ? "Saved as source-linked annotations. Open the original passage to read them."
                        : "Accepted. Find the new material in Sources & notes, Study sets or Courses.",
                  );
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Accept into workspace
            </button>
            <button
              disabled={!!artifact.targetIds.length}
              onClick={() =>
                updateArtifact({
                  ...artifact,
                  status: "rejected",
                  updated: Date.now(),
                })
              }
            >
              Reject draft
            </button>
            <button
              onClick={() =>
                updateArtifact({
                  ...artifact,
                  status: "superseded",
                  updated: Date.now(),
                })
              }
            >
              Mark superseded
            </button>
            <button
              onClick={() =>
                download(
                  artifact.title + ".json",
                  JSON.stringify(artifact, null, 2),
                )
              }
            >
              Export artifact
            </button>
          </div>
          {artifact.targetIds.map((t) =>
            w.sets.some((s) => s.id === t) ? (
              <button key={t} onClick={() => openSet(t)}>
                Open accepted study set
              </button>
            ) : w.questionCollections?.some((c) => c.id === t) ? (
              <button key={t} onClick={() => openQuestions(t)}>
                Open accepted question collection
              </button>
            ) : w.courses.some((c) => c.id === t) ? (
              <button key={t} onClick={() => openCourse(t)}>
                Open accepted learning path
              </button>
            ) : w.notes.some((n) => n.id === t) ? (
              <button
                key={t}
                onClick={() =>
                  openSource(
                    w.notes.find((n) => n.id === t)?.sourceId || "",
                    w.notes.find((n) => n.id === t)?.sourceRevision,
                  )
                }
              >
                Open accepted note in library
              </button>
            ) : null,
          )}
          {artifact.versions.length < 50 && (
            <button
              onClick={() =>
                updateArtifact({
                  ...artifact,
                  versions: [
                    ...artifact.versions,
                    { body: artifact.body, time: Date.now() },
                  ],
                })
              }
            >
              Keep a revision checkpoint
            </button>
          )}
        </Modal>
      )}
    </>
  );
}
