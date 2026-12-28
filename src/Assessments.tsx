import { jumpTo } from "./frame/scroll";
import { PassagePicker, versionName } from "./PassagePicker";
import { Folded } from "./Folded";
import type { Refusable } from "./useWorkspace";
import { responseLines } from "./QuizRunner";
import { useEffect, useMemo, useRef, useState } from "react";
import { QuestionPager, questionPageStart } from "./QuestionPager";
import { useClock } from "./useCountdown";
import { id, type Workspace, type ContextItem } from "./model";
import {
  validateCollection,
  validateBindings,
  answerRun,
  activeTest,
  checkPractice,
  disclose,
  keepCaseItems,
  missedItems,
  blankFor,
  newItem,
  CHOICE_FORMATS,
  runnable,
  questionReview,
  OLDER_DRAFT,
  saveCollection,
  startRun,
  submitRun,
  type QuestionSource,
  type QuestionCollection,
  type ChoiceItem,
  type ChoiceFormat,
  type AssessmentRun,
  type ChoiceAttempt,
  asTyped,
} from "./assessment";
import QuestionFields from "./QuestionFields";
import { QuestionDraftManager } from "./QuestionDraftManager";
import { questionDraftTarget } from "./question-draft-lookup";
import { QuestionObjectiveSelect } from "./QuestionObjectiveSelect";
import { questionObjectiveChoices } from "./question-objective-choices";
import QuizRunner from "./QuizRunner";
import ItemMetaEditor from "./ItemMetaEditor";
import { importDraftBody, lintItems } from "./emt";
import { questionDueState } from "./weak-spots";
import { FORMAT_LABEL } from "./emt";
import { importItembankBank } from "./itembank-import";
import { Rich, date } from "./ui";
import { shuffled } from "./engine";
import { download } from "./storage";
import { draftPicture, editDraftItem } from "./library-actions";
import { storeFor, storing, holdsQuit } from "./slow-jobs";
import type { Act } from "./useWorkspace";
import { collectionGroups } from "./collection-groups";
import FileCollections from "./FileCollections";
import { unfileCollection } from "./collection-filing";
import { agentCheckedCount } from "./agent-checked";

const REFUSED = "Not saved. Something it overlaps with changed while the file was being read. Check your question drafts, then pick the file again.";

export default function Assessments({
  w,
  change,
  act: handOver,
  organizeLatest,
  undoId,
  goBack,
  openSource,
  readCitation,
  assist,
  seed,
  initialCollectionId,
  runId: routedRunId,
  reviewItemId,
  onRunChange,
}: {
  w: Workspace;
  /** False when the change was refused, because something else changed first. */
  change: (w: Workspace) => Refusable;
  // Organizing writes (filing collections into a course) stay undoable from the save bar.
  organizeLatest: (fn: (current: Workspace) => Workspace) => number | undefined;
  /** For pictures: hands over one action, applied to the newest library. */
  act: Act;
  /** The undo step on offer now, and the way to take one back. */
  undoId?: number;
  goBack?: (id: number) => void;
  openSource: (id: string, revision?: string, page?: number) => void;
  readCitation?: import("react").ComponentProps<typeof QuizRunner>["readCitation"];
  assist: (context: ContextItem[]) => void;
  seed?: QuestionSource;
  initialCollectionId?: string;
  runId?: string; reviewItemId?: string; onRunChange?: (id: string) => void;
}) {
  const [selected, setSelected] = useState(initialCollectionId || ""),
    [draftId, setDraftId] = useState(""),
    [localRunId, setLocalRunId] = useState(activeTest(w)?.id || ""),
    [error, setError] = useState(""),
    [sourceId, setSourceId] = useState(seed?.id || w.sources[0]?.id || ""),
    [revision, setRevision] = useState(seed?.revision || ""),
    [excerpt, setExcerpt] = useState(seed?.excerpt || ""),
    [page, setPage] = useState(seed?.page?.toString() || ""),
    [count, setCount] = useState(10),
    [timer, setTimer] = useState(0),
    [shuffle, setShuffle] = useState(false),
    [formats, setFormats] = useState<ChoiceFormat[]>([...CHOICE_FORMATS]),
    [newFormat, setNewFormat] = useState<ChoiceFormat | "true-false">(
      "single-choice",
    ),
    [notice, setNotice] = useState(""),
    [subset, setSubset] = useState<string[]>([]),
    [sourceFilter, setSourceFilter] = useState(""),
    [objectiveFilter, setObjectiveFilter] = useState("");
  const [draftPage, setDraftPage] = useState(0);
  const draftHeading = useRef<HTMLHeadingElement>(null);
  const passageSummary = useRef<HTMLElement>(null);
  // A passage carried over from a source lands on its maker, open and in view.
  useEffect(() => {
    if (!seed) return;
    const summary = passageSummary.current;
    jumpTo(summary);
    summary?.focus?.();
  }, [seed]);
  const [showAdvisories, setShowAdvisories] = useState(false);
  const [checkedDraft, setCheckedDraft] = useState<QuestionCollection>();
  const runId = onRunChange ? routedRunId : localRunId;
  const setRunId = onRunChange ?? setLocalRunId;
  const groups = useMemo(() => collectionGroups(w), [w]);
  const c = w.questionCollections?.find((c) => c.id === selected),
    draft = w.questionDrafts?.find((d) => d.id === draftId),
    run = activeTest(w) || w.assessmentRuns?.find((r) => r.id === runId);
  const source = w.sources.find((s) => s.id === sourceId),
    rev = source?.revisions.find((r) => r.id === (revision || source.current));
  const now = useClock(60000, !run);
  const dueState = useMemo(() => questionDueState(w, [], now), [w, now]);
  const replacing = useRef("");
  useEffect(() => { replacing.current = ""; }, [draftId]);
  function act(fn: () => void) {
    try {
      setError("");
      fn();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function binding(): QuestionSource {
    if (!source || !rev) throw new Error("Import or select a source first.");
    return {
      id: source.id,
      revision: rev.id,
      title: source.title,
      excerpt,
      ...(page ? { page: Number(page) } : {}),
    };
  }
  function putDraft(collection: QuestionCollection, existingId = draftId) {
    const existing = w.questionDrafts?.find((entry) => entry.id === existingId);
    const d = {
      ...existing,
      id: existingId || id(),
      collectionId: collection.id,
      body: JSON.stringify(collection),
      updated: Date.now(),
    };
    if (change({
      ...w,
      questionDrafts: [
        ...(w.questionDrafts || []).filter((x) => x.id !== d.id),
        d,
      ],
    }) === false) return false;
    if (d.id !== draftId) { setDraftPage(0); setShowAdvisories(false); }
    setDraftId(d.id);
  }
  function openDraft(collection: QuestionCollection) {
    putDraft(structuredClone(collection), "");
    setSelected(collection.id);
  }
  function launch(
    collection: QuestionCollection,
    mode: AssessmentRun["mode"],
    items: ChoiceItem[],
  ) {
    const chosen = shuffle ? keepCaseItems(shuffled(items), items) : items;
    const next = startRun(w, collection, mode, chosen, timer);
    if (change(next) === false) return;
    setRunId(next.assessmentRuns!.at(-1)!.id);
    setDraftId("");
  }
  function SourceControls({
    q,
    edit,
  }: {
    q?: ChoiceItem;
    edit?: (q: ChoiceItem) => void;
  }) {
    const s = q ? w.sources.find((s) => s.id === q.source.id) : source;
    const r = q ? s?.revisions.find((r) => r.id === q.source.revision) : rev;
    return (
      <div className="panel">
        <label>
          Source
          <select
            aria-label="Source"
            value={q?.source.id || sourceId}
            onChange={(e) => {
              const s = w.sources.find((s) => s.id === e.target.value)!;
              if (q && edit)
                edit({
                  ...q,
                  source: {
                    id: s.id,
                    revision: s.current,
                    title: s.title,
                    excerpt: "",
                  },
                });
              else {
                setSourceId(s.id);
                setRevision(s.current);
                setExcerpt("");
                setPage("");
              }
            }}
          >
            <option value="">Choose a reading</option>
            {w.sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        {(s?.revisions.length ?? 0) > 1 && <label>
          Version
          <select
            aria-label="Source revision"
            value={q?.source.revision || rev?.id || ""}
            onChange={(e) =>
              q && edit
                ? edit({
                    ...q,
                    source: {
                      ...q.source,
                      revision: e.target.value,
                      excerpt: "",
                      page: undefined,
                    },
                  })
                : (setRevision(e.target.value), setExcerpt(""), setPage(""))
            }
          >
            {s?.revisions.map((r) => (
              <option key={r.id} value={r.id}>
                {versionName(r, s)}
              </option>
            ))}
          </select>
        </label>}
        {r?.extraction?.pages && (
          <label>
            Page
            <select
              aria-label="Source page (optional)"
              value={q?.source.page?.toString() ?? page}
              onChange={(e) =>
                q && edit
                  ? edit({
                      ...q,
                      source: {
                        ...q.source,
                        page: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                      },
                    })
                  : setPage(e.target.value)
              }
            >
              <option value="">Every page</option>
              {r.extraction.pages.map((p) => (
                <option key={p.number} value={p.number}>
                  {p.number}
                </option>
              ))}
            </select>
          </label>
        )}
        {r && (
          <PassagePicker text={r.text} pages={r.extraction?.pages} page={Number(q?.source.page ?? page) || undefined} picked={q?.source.excerpt ?? excerpt}
            pick={(words, at) => q && edit ? edit({ ...q, source: { ...q.source, excerpt: words, page: at } }) : (setError(""), setExcerpt(words), setPage(at ? String(at) : ""))} />
        )}
        <label>
          Exact source passage
          <textarea
            rows={3}
            placeholder="Select words above, or paste them here"
            value={q?.source.excerpt ?? excerpt}
            onChange={(e) =>
              q && edit
                ? edit({
                    ...q,
                    source: { ...q.source, excerpt: e.target.value },
                  })
                : setExcerpt(e.target.value)
            }
          />
        </label>
      </div>
    );
  }
  const editing = useMemo((): QuestionCollection | undefined => {
    try { return draft ? JSON.parse(draft.body) : undefined; }
    catch { return undefined; }
  }, [draft?.body]);
  const pageSize = 8;
  const firstDraftItem = questionPageStart(draftPage, editing?.items.length ?? 0, pageSize);
  const visibleDraftItems = editing?.items.slice(firstDraftItem, firstDraftItem + pageSize) ?? [];
  const cases = useMemo(() => editing?.items.flatMap(x => x.case ? [x.case] : []) ?? [], [editing]);
  const auditTarget = editing && editing.items.length <= pageSize ? editing :
    showAdvisories && checkedDraft?.id === editing?.id ? checkedDraft : undefined;
  const advisories = useMemo(() => auditTarget ? lintItems(auditTarget.items) : [], [auditTarget]);
  const staleAdvisories = showAdvisories && auditTarget !== editing;
  const pageIds = new Set(visibleDraftItems.map(q => q.id));
  const pageAdvisories = advisories.filter(f => !f.itemId || pageIds.has(f.itemId));
  function turnDraftPage(page: number) {
    setDraftPage(page);
    requestAnimationFrame(() => draftHeading.current?.focus());
  }
  const selection =
    (!run && c ? c.items : undefined)
      ?.filter(
        (q) =>
          runnable(q) &&
          (!subset.length || subset.includes(q.id)) &&
          formats.includes(q.format) &&
          (!sourceFilter || q.source.id === sourceFilter) &&
          (!objectiveFilter || q.objectiveId === objectiveFilter),
      )
      .slice(0, count) || [];
  return (
    <>
      {run ? <h1 className="sr-only">{run.submitted === undefined ? "Quiz" : "Quiz results"}</h1> : <div className="page-top">
        <h1>Make questions</h1>
        <p>
          Pick a passage, write questions about it, then practice them.
        </p>
      </div>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {run ? (
        <QuizRunner
          key={`${run.id}/${reviewItemId ?? ""}`}
          w={w}
          runId={run.id}
          reviewItemId={reviewItemId}
          change={change}
          openSource={openSource}
          readCitation={readCitation}
          openRun={setRunId}
          exitLabel="Back to question collections"
          exit={() => {
            if (run.collectionId) setSelected(run.collectionId);
            setRunId("");
          }}
        />
      ) : editing ? (
        <section>
          <h2 ref={draftHeading} tabIndex={-1}>{c ? "Edit questions" : "New questions"}</h2>
          <p className="muted">
            Your draft saves itself as you type. Nothing joins your practice until
            you press Save, which checks every question first.
          </p>
          <label>
            Collection title
            <input
              value={editing.title}
              onChange={(e) => putDraft({ ...editing!, title: e.target.value })}
            />
          </label>
          {editing.items.length > pageSize && <p role="status">Editing questions {firstDraftItem + 1} to {firstDraftItem + visibleDraftItems.length} of {editing.items.length}</p>}
          <QuestionPager label="Draft question pages" first={firstDraftItem} total={editing.items.length} size={pageSize} onPage={turnDraftPage} />
          {visibleDraftItems.map((q, i) => (
            <article className="panel" key={q.id}>
              <h3 tabIndex={-1} id={`draft-item-${q.id}`}>
                Question {firstDraftItem + i + 1}{q.revision > 1 ? ` · revision ${q.revision}` : ""}
                {q.meta?.status ? " · " + q.meta.status : ""}
              </h3>
              <Folded className="question-passage" start={!q.source.excerpt.trim()} summary={q.source.excerpt.trim() ? <>About “{q.source.excerpt.trim().replace(/\s+/g, " ").slice(0, 160)}{q.source.excerpt.trim().length > 160 ? "…" : ""}”</> : "Pick the passage it is about"}>
              {SourceControls({
                q,
                edit: (q) =>
                  putDraft({
                    ...editing!,
                    items: editing!.items.map((x) => (x.id === q.id ? q : x)),
                  }),
              })}
              </Folded>
              <QuestionFields
                q={q}
                cases={cases}
                storePicture={(store) => storeFor(draftPicture(draftId, q.id), store, (src) =>
                  handOver(editDraftItem(draftId, q.id, (now) => ({ image: { src, alt: now.image?.alt ?? "" } })), { undo: "end", now: true }))}
                edit={(changes) =>
                  putDraft({
                    ...editing!,
                    items: editing!.items.map((x) =>
                      x.id === q.id ? { ...q, ...changes } : x,
                    ),
                  })
                }
              />
              <ItemMetaEditor
                q={q}
                edit={(meta) =>
                  putDraft({
                    ...editing!,
                    items: editing!.items.map((x) =>
                      x.id === q.id
                        ? {
                            ...q,
                            meta: Object.keys(meta).length ? meta : undefined,
                          }
                        : x,
                    ),
                  })
                }
              />
              {(!!q.objectiveId || questionObjectiveChoices(w).length > 0) && <QuestionObjectiveSelect w={w} value={q.objectiveId} change={(objectiveId) =>
                    putDraft({
                      ...editing!,
                      items: editing!.items.map((x) =>
                        x.id === q.id
                          ? { ...q, objectiveId }
                          : x,
                      ),
                    })
                  } />}
              <button
                disabled={editing!.items.length === 1}
                onClick={() =>
                  putDraft({
                    ...editing!,
                    items: editing!.items.filter((x) => x.id !== q.id),
                  })
                }
              >
                Remove question {firstDraftItem + i + 1}
              </button>
            </article>
          ))}
          {(editing.items.length > pageSize || advisories.length > 0) &&
            <details className="panel" open={editing.items.length <= pageSize || showAdvisories}
              onToggle={e => {
                if (editing.items.length > pageSize) {
                  setShowAdvisories(e.currentTarget.open);
                  setCheckedDraft(e.currentTarget.open ? editing : undefined);
                }
              }}>
              <summary>Advisory checks{!staleAdvisories && pageAdvisories.length > 0 ? ` (${pageAdvisories.length})` : ""}</summary>
              {staleAdvisories ? <p>The draft has changed. <button onClick={() => setCheckedDraft(editing)}>Recheck draft</button></p> :
                pageAdvisories.length ? <ul aria-label="Advisory checks">{pageAdvisories.map((f, i) =>
                <li key={i}>{f.message}</li>)}</ul> : <p>No advisory findings for the questions on this page.</p>}
            </details>}
          <QuestionPager label="Draft question pages, bottom" first={firstDraftItem} total={editing.items.length} size={pageSize} onPage={turnDraftPage} />
          <div className="row wrap">
            <label>
              New question format
              <select
                aria-label="New question format"
                value={newFormat}
                onChange={(e) =>
                  setNewFormat(e.target.value as ChoiceFormat | "true-false")
                }
              >
                {CHOICE_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {FORMAT_LABEL[f]}
                  </option>
                ))}
                <option value="true-false">True or false</option>
              </select>
            </label>
            <button
              onClick={() => {
                const src = structuredClone(editing!.items.at(-1)!.source);
                const item =
                  newFormat === "true-false"
                    ? {
                        ...blankFor("single-choice", src),
                        options: [
                          { id: id(), text: "True", rationale: "" },
                          { id: id(), text: "False", rationale: "" },
                        ],
                      }
                    : blankFor(newFormat, src);
                putDraft({ ...editing!, items: [...editing!.items, item] });
                setDraftPage(Math.floor(editing!.items.length / pageSize));
                requestAnimationFrame(() => document.getElementById(`draft-item-${item.id}`)?.focus());
              }}
            >
              Add question
            </button>
            <button
              className="primary"
              onClick={() =>
                act(() => {
                  if (storing(`draft/${draftId}/`)) throw new Error("A picture is still being stored in this draft. Save again in a moment.");
                  // A second press counts only for the same draft and the same saved questions.
                  const pair = `${draftId}/${w.questionCollections?.find((c) => c.id === editing!.id)?.updated}`, again = replacing.current === pair;
                  replacing.current = "";
                  let next;
                  try { next = saveCollection(w, editing!, draftId, again); } catch (e) { if ((e as Error).message === OLDER_DRAFT) replacing.current = pair; throw e; }
                  if (change(next) === false) return;
                  setSelected(editing!.id);
                  setDraftId("");
                })
              }
            >
              Save questions
            </button>
            <button onClick={() => setDraftId("")}>Leave draft</button>
            <button
              onClick={() => download("question-draft.json", draft!.body)}
            >
              Export draft
            </button>
          </div>
        </section>
      ) : (
        <>
          {!!w.questionDrafts?.length && <QuestionDraftManager drafts={w.questionDrafts} openDraft={(d, itemId) => act(() => {
            const target = questionDraftTarget(w.questionDrafts || [], d.id, itemId, pageSize);
            setDraftPage(target.page); setShowAdvisories(false);
            setDraftId(target.draft.id);
            setSelected(target.draft.collectionId);
            requestAnimationFrame(() => {
              if (target.itemId) document.getElementById(`draft-item-${target.itemId}`)?.focus();
              else draftHeading.current?.focus();
            });
          })} />}
          <details open={!!seed || !w.questionCollections?.length} aria-label="Create from a source passage">
            <summary ref={passageSummary}>Create from a source passage</summary>
            {seed && <p className="muted small" role="status">Passage loaded from {seed.title}{seed.page ? `, page ${seed.page}` : ""}. Check the words, then write questions about them.</p>}
            {SourceControls({})}
            <div className="row wrap">
              <button
                className="primary"
                onClick={() =>
                  act(() => {
                    const source = binding();
                    if (!excerpt.trim())
                      throw new Error("Pick the words your questions are about first.");
                    putDraft(
                      {
                        id: id(),
                        title: "Untitled question collection",
                        items: [newItem(source)],
                        updated: Date.now(),
                      },
                      "",
                    );
                    setSelected("");
                  })
                }
              >
                Write questions
              </button>
              <button
                onClick={() =>
                  act(() => {
                    const s = binding();
                    if (!excerpt.trim()) throw new Error("Pick the words your questions are about first.");
                    assist([
                      {
                        kind: "source",
                        id: s.id,
                        revision: s.revision,
                        title: s.title,
                        text: s.excerpt,
                        ...(s.page === undefined ? {} : { sourcePage: s.page }),
                      },
                    ]);
                  })
                }
              >
                Ask AI for questions
              </button>
            </div>
          </details>
          <details className="panel question-imports">
            <summary>Import questions and reviewed collections</summary>
          <section>
            <h2>Import an authoring draft</h2>
            <p className="muted">
              Imported questions always arrive as drafts with an unconfirmed
              key. Importing the same file again adds nothing.
            </p>
            <label>
              Authoring draft file (.json)
              <input
                type="file"
                accept="application/json,.json"
                aria-label="Authoring draft file"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  act(() => setNotice(""));
                  try {
                    const r = importDraftBody(w, await holdsQuit(f.text()));
                    if (r.added && change(r.workspace) === false) throw new Error(REFUSED);
                    setNotice(
                      `${r.added} question(s) added as drafts, ${r.skipped} already present.`,
                    );
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              />
            </label>
            <label>
              itembank bank file (.md)
              <input
                type="file"
                accept="text/markdown,text/plain,.md,.markdown,.txt"
                aria-label="itembank bank file"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  act(() => setNotice(""));
                  try {
                    const r = importItembankBank(w, await holdsQuit(f.text()), f.name);
                    if (r.added && change(r.workspace) === false) throw new Error(REFUSED);
                    setNotice(
                      `${r.added} question(s) added as drafts from ${f.name}.` +
                        (r.skipped.length
                          ? ` Not converted: ${r.skipped
                              .map((s) => `${s.label} (${s.reason})`)
                              .join("; ")}`
                          : ""),
                    );
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              />
            </label>
            <p className="muted small">
              Converts multiple choice, multiple response, table, sort and
              build items. The bank is kept as a source so each question can be
              checked against its own text.
            </p>
            {notice && <p role="status">{notice}</p>}
          </section>
          <section className="panel">
            <h2>Open a source-reviewed collection</h2>
            <p className="muted">For a collection checked outside Lumen. Review records must match its exact content and its sources must already be in this workspace. Opening creates an editable draft; saving updates the matching collection and preserves history.</p>
            <label>Source-reviewed collection (.json)
              <input type="file" accept="application/json,.json" aria-label="Source-reviewed collection file"
                onChange={async e => {
                  const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
                  try {
                    const c = validateCollection(JSON.parse(await holdsQuit(f.text())));
                    validateBindings(w, c);
                    if (c.items.some(q => q.meta?.keyOrigin !== "agent" || q.meta?.status !== "reviewed" || !q.meta.audit?.sourceReview))
                      throw new Error("Every item needs a current, recorded agent source review.");
                    // Its time comes from outside Lumen, so it can't say which saved questions it was made from.
                    if (putDraft({ ...c, updated: 0 }, "") === false) throw new Error(REFUSED);
                    setSelected(c.id); setError("");
                  } catch (err) { setError((err as Error).message); }
                }} />
            </label>
          </section>
          </details>
          {!!w.assessmentRuns?.length && (
            <section className="panel">
              <h2>Saved runs</h2>
              {[...w.assessmentRuns].reverse().map((r) => (
                <button key={r.id} onClick={() => setRunId(r.id)}>
                  {r.title} · {r.mode} ·{" "}
                  {r.submitted === undefined
                    ? "Resume unfinished"
                    : r.mode === "test"
                      ? (r.denominator ? `${r.score}/${r.denominator}` : "Awaiting marks") +
                        (r.denominator && r.denominator < r.items.length
                          ? ` · ${r.items.length - r.denominator} awaiting marks` : "")
                      : "Finished"}
                </button>
              ))}
            </section>
          )}
          <FileCollections w={w} groups={groups} change={organizeLatest} undoId={undoId} goBack={goBack} />
          {groups.map((g, gi) => {
            const label = g.label;
            const tiles = (
              <div className="source-grid">
                {g.collections.map((c) => (
                  <div key={c.id} className="collection-card">
                  <button
                    className="collection-open"
                    onClick={() => {
                      setSelected(c.id);
                      setSubset([]);
                    }}
                  >
                    <h3>{c.title}</h3>
                    <p>
                      {c.items.length} questions ·{" "}
                      {c.items.filter((q) => dueState.dueIds.has(q.id)).length} due
                      {(() => {
                        const n = c.items.filter((q) => runnable(q) && !dueState.tried(q)).length;
                        return n ? ` · ${n} not tried` : "";
                      })()}
                      {agentCheckedCount(c.items) > 0 && ` · ${agentCheckedCount(c.items)} AI-checked`}
                    </p>
                  </button>
                  {w.courses.some((x) => x.questionCollectionIds?.includes(c.id)) && (
                    <div className="collection-card-foot">
                      <button className="quiet small" onClick={() => organizeLatest((now) => unfileCollection(now, c.id))}>Remove from course</button>
                    </div>
                  )}
                  </div>
                ))}
              </div>
            );
            const heading = label;
            return g.collections.length > 6 ? (
              <details key={g.kind + label} className="collection-group" open={gi === 0}>
                <summary><h3>{heading} <span className="muted">({g.collections.length})</span></h3>{g.kind === "course" && <span className="badge">In your courses</span>}</summary>
                <section aria-label={`${label} collections`}>{tiles}</section>
              </details>
            ) : (
              <section key={g.kind + label} className="collection-group" aria-label={`${label} collections`}>
                <div className="collection-group-head"><h3>{heading} <span className="muted">({g.collections.length})</span></h3>{g.kind === "course" && <span className="badge">In your courses</span>}</div>
                {tiles}
              </section>
            );
          })}
          {c && (
            <section className="panel">
              <div className="row between wrap">
                <h2>{c.title}</h2>
                <button onClick={() => openDraft(c)}>
                  Edit questions and keys
                </button>
              </div>
              <p>
                Review follows the current learning demand.
                Prompt/options/key/format changes reset incompatible evidence;
                citation-only corrections retain it. Repeated feedback-assisted
                responses are not independent demonstrations.
              </p>
              <label>
                Question count
                <input
                  type="number"
                  min="1"
                  max={c.items.length}
                  value={count}
                  onChange={(e) =>
                    setCount(Math.max(1, Number(e.target.value)))
                  }
                />
              </label>
              <label>
                Timer minutes (0 = none)
                <input
                  type="number"
                  min="0"
                  max="1440"
                  value={timer}
                  onChange={(e) =>
                    setTimer(Math.max(0, Number(e.target.value)))
                  }
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={shuffle}
                  onChange={(e) => setShuffle(e.target.checked)}
                />
                Shuffle questions
              </label>
              {CHOICE_FORMATS.map((f) => (
                <label className="check" key={f}>
                  <input
                    type="checkbox"
                    checked={formats.includes(f)}
                    onChange={(e) =>
                      setFormats(
                        e.target.checked
                          ? [...formats, f]
                          : formats.filter((x) => x !== f),
                      )
                    }
                  />
                  {FORMAT_LABEL[f]}
                </label>
              ))}
              <label>
                Source filter
                <select
                  aria-label="Source filter"
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                >
                  <option value="">All sources</option>
                  {[
                    ...new Map(
                      c.items.map((q) => [q.source.id, q.source]),
                    ).values(),
                  ].map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
              {c.items.some((q) => q.objectiveId) && (
                <label>
                  Objective filter
                  <select
                    aria-label="Objective filter"
                    value={objectiveFilter}
                    onChange={(e) => setObjectiveFilter(e.target.value)}
                  >
                    <option value="">All objectives</option>
                    {[
                      ...new Set(
                        c.items.map((q) => q.objectiveId).filter(Boolean),
                      ),
                    ].map((o) => (
                      <option key={o} value={o}>
                        {w.courses
                          .flatMap((c) => c.objectives)
                          .find((x) => x.id === o)?.title || o}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <details>
                <summary>Choose a subset (empty = all)</summary>
                {c.items.map((q) => (
                  <label className="check" key={q.id}>
                    <input
                      type="checkbox"
                      checked={subset.includes(q.id)}
                      onChange={(e) =>
                        setSubset(
                          e.target.checked
                            ? [...subset, q.id]
                            : subset.filter((x) => x !== q.id),
                        )
                      }
                    />
                    {q.prompt}
                  </label>
                ))}
              </details>
              <div className="row wrap">
                <button
                  className="primary"
                  disabled={!selection.length}
                  onClick={() => act(() => launch(c, "practice", selection))}
                >
                  Start practice ({selection.length})
                </button>
                <button
                  disabled={!selection.length}
                  onClick={() => act(() => launch(c, "test", selection))}
                >
                  Start test ({selection.length})
                </button>
                <button
                  disabled={
                    !c.items.some(
                      (q) => runnable(q) && dueState.dueIds.has(q.id),
                    )
                  }
                  onClick={() =>
                    act(() =>
                      launch(
                        c,
                        "practice",
                        c.items.filter(
                          (q) => runnable(q) && dueState.dueIds.has(q.id),
                        ),
                      ),
                    )
                  }
                >
                  Practice Due
                </button>
              </div>
              {c.items.map((q) => {
                const typed = (a: ChoiceAttempt) => asTyped(w.assessmentRuns?.find((r) => r.id === a.runId), a);
                const review = questionReview(w, q, now),
                  history = (w.questionAttempts || []).filter(
                    (a) => a.snapshot.id === q.id,
                  );
                return (
                  <article className="panel" key={q.id}>
                    <h3>{q.prompt}</h3>
                    <p>
                      {!dueState.tried(q) ? "Not tried" : dueState.dueIds.has(q.id) ? "Due now" : "Due " + date(review.due)} ·
                      streak {review.streak} · {review.independent} independent
                      correct
                    </p>
                    <p>{review.reason}</p>
                    <button
                      onClick={() =>
                        openSource(
                          q.source.id,
                          q.source.revision,
                          q.source.page,
                        )
                      }
                    >
                      Source: {q.source.title}
                    </button>
                    <details>
                      <summary>Item history ({history.length})</summary>
                      {history.map((a) => (
                        <div className="panel" key={a.id}>
                          <p>
                            {date(a.time)} · r{a.snapshot.revision} ·{" "}
                            {a.correct ? "Correct" : "Missed"} · {a.assistance}
                          </p>
                          <p>
                            Raw selection:{" "}
                            {responseLines(a.snapshot, typed(a))
                              .join(" · ") || "Unanswered"}
                          </p>
                          <pre className="context-preview">
                            {JSON.stringify({ ...a, response: typed(a) }, null, 2)}
                          </pre>
                          <button
                            onClick={() =>
                              change({
                                ...w,
                                questionMarks: [
                                  ...(w.questionMarks || []),
                                  {
                                    id: id(),
                                    attemptId: a.id,
                                    correct: !a.correct,
                                    note: "Learner later mark; original raw score and schedule unchanged.",
                                    time: Date.now(),
                                  },
                                ],
                              })
                            }
                          >
                            Record separate later{" "}
                            {a.correct ? "incorrect" : "correct"} mark
                          </button>
                          {w.questionMarks
                            ?.filter((m) => m.attemptId === a.id)
                            .map((m) => (
                              <p key={m.id}>
                                Later mark: {String(m.correct)}. {m.note}
                              </p>
                            ))}
                        </div>
                      ))}
                    </details>
                  </article>
                );
              })}
            </section>
          )}
        </>
      )}
    </>
  );
}
