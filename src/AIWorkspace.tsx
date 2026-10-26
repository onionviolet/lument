import { activeTest, MENTAL_ACTIONS, NREMT_DOMAINS } from "./assessment";
import { lintItems } from "./emt";
import StructuredDraftEditor from "./StructuredDraftEditor";
import { useEffect, useRef, useState } from "react";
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

export default function AIWorkspace({
  w,
  change,
  seed = [],
  initialArtifact = "",
  openSource,
  openSet,
  openCourse,
  openQuestions,
  saveArtifact,
}: {
  w: Workspace;
  change: (w: Workspace) => void;
  saveArtifact: (a: AIArtifact) => void;
  seed?: ContextItem[];
  initialArtifact?: string;
  openSource: (id: string, revision?: string) => void;
  openSet: (id: string) => void;
  openCourse: (id: string) => void;
  openQuestions: (id: string) => void;
}) {
  const [query, setQuery] = useState(seed[0]?.title || ""),
    [selected, setSelected] = useState<ContextItem[]>(seed),
    [action, setAction] = useState<AIAction>("explain"),
    [request, setRequest] = useState(""),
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
  const [questionFormat, setQuestionFormat] = useState("both");
  const [cellDomain, setCellDomain] = useState("");
  const [cellChapter, setCellChapter] = useState("");
  const [cellAction, setCellAction] = useState("");
  const config = configuration(w),
    latest = useRef(w),
    alive = useRef(true),
    controller = useRef<AbortController | null>(null);
  latest.current = w;
  useEffect(() => {
    alive.current = true;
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
  function prepare() {
    if (activeTest(w))
      throw new Error(
        "AI assistance is unavailable during the active test. Submit first.",
      );
    const scopedRequest =
      action === "assessment"
        ? `${request}\nGenerate ${questionCount} questions. Formats: ${questionFormat}.${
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
    if (!w.preferences.aiEnabled)
      throw new Error("Enable optional AI in Settings first.");
    if (!selected.length)
      throw new Error("Select a passage or saved object first.");
    const size = utf8Bytes(
      JSON.stringify({
        request: scopedRequest,
        context: selected,
      }),
    );
    const initial = route(config, action, size, localOnly, navigator.onLine);
    const payload = buildPayload(
      initial.provider,
      action,
      selected,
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
      selected,
      scopedRequest,
      config.style,
      mode,
    );
    checkRequestSize(chosen.provider, JSON.stringify(finalPayload));
    return {
      ...chosen,
      payload: finalPayload,
      context: structuredClone(selected),
      request: scopedRequest,
      action,
    };
  }
  async function generate() {
    if (!preview || busy) return;
    if (preview.needsApproval && !approvedOffDevice) return;
    const approved = preview;
    setBusy(true);
    setError("");
    controller.current = new AbortController();
    const timer = setTimeout(
      () =>
        controller.current?.abort(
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
        controller.current.signal,
      );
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
        <span className="eyebrow">OPTIONAL CAPABILITIES, DURABLE WORK</span>
        <h1>Learning studio</h1>
        <p>
          Find what you already own, select a small context, and review what a
          model proposes.
        </p>
      </div>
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
            Personal notes, related sources and previous mistakes are excluded
            until you select them. Edit the passage below to use only the part
            you need.
          </p>
          {selected.map((c, i) => (
            <div className="panel" key={i}>
              <span className="badge">
                {c.kind} · {c.title}
              </span>
              <label>
                Selected context
                <textarea
                  value={c.text}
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
                onClick={() => setSelected(selected.filter((_, j) => j !== i))}
              >
                Remove from context
              </button>
            </div>
          ))}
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
                Generated formats
                <select
                  aria-label="Generated formats"
                  value={questionFormat}
                  onChange={(e) => setQuestionFormat(e.target.value)}
                >
                  <option value="both">Both formats</option>
                  <option value="single-choice">Single choice</option>
                  <option value="multiple-response">Multiple response</option>
                </select>
              </label>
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
          <button
            className="primary"
            onClick={() => {
              try {
                setError("");
                setPreview(prepare());
                setApprovedOffDevice(false);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Preview request
          </button>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </section>
      </div>
      <section className="panel">
        <h2>Your durable drafts</h2>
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
        <summary>Implemented learning primitives</summary>
        {primitives.map((p) => (
          <article key={p.kind}>
            <h3>{p.title}</h3>
            <p>
              Input: {p.input}. Checking: {p.grading}. Saved state:{" "}
              {p.persisted}. Accessible fallback: {p.accessibility}. Export:{" "}
              {p.export}. Phone supported.
            </p>
          </article>
        ))}
        <p>
          Cards and the six direct study modes remain available in Study sets.
          No generated executable code is installed.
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
          <div className="row">
            <button
              className="primary"
              disabled={busy || (preview.needsApproval && !approvedOffDevice)}
              onClick={generate}
            >
              {busy ? "Generating…" : "Send this request"}
            </button>
            {busy && (
              <button onClick={() => controller.current?.abort()}>
                Cancel request
              </button>
            )}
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
          {["course", "practice", "assessment"].includes(artifact.action) ? (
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
                    openSource(c.id, c.revision);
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
                    ["course", "practice", "assessment"].includes(
                      artifact.action,
                    )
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
                  change(acceptArtifact(w, artifact));
                  setError(
                    "Accepted. Find the new material in Sources & notes, Study sets or Courses.",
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
