import { useMemo, useState } from "react";
import type { Workspace } from "./model";
import {
  NREMT_DOMAINS,
  activeTest,
  questionReview,
  setItemMeta,
  startRun,
  statusOf,
  type ChoiceFormat,
  type DomainId,
  type ItemStatus,
  type RunExtras,
  type ChoiceItem,
} from "./assessment";
import {
  DOMAIN_LABEL,
  DOMAIN_WEIGHT,
  FORMAT_LABEL,
  MOCK_MAX,
  MOCK_MIN,
  MOCK_MINUTES,
  buildAdaptive,
  buildMock,
  buildPractice,
  keepCases,
  coverage,
  distractorUsage,
  domainEvidence,
  lintItems,
  originsOf,
  placedItems,
  pool,
  type Built,
  type Placed,
} from "./emt";
import ItemMetaEditor from "./ItemMetaEditor";
import QuizRunner from "./QuizRunner";
import { Rich } from "./ui";

type Tab = "start" | "coverage" | "items" | "evidence";
export default function QuizHub({
  w,
  change,
  openSource,
  openQuestions,
}: {
  w: Workspace;
  change: (w: Workspace) => void;
  openSource: (id: string, revision?: string, page?: number) => void;
  openQuestions: () => void;
}) {
  const [tab, setTab] = useState<Tab>("start");
  const [runId, setRunId] = useState(activeTest(w)?.id || "");
  const [error, setError] = useState("");
  const [domain, setDomain] = useState<string>("all");
  const [count, setCount] = useState(10);
  const [mode, setMode] = useState<"practice" | "test">("practice");
  const [weighting, setWeighting] = useState<
    "blueprint" | "format-mix" | "even"
  >("blueprint");
  const [minutes, setMinutes] = useState(0);
  const [forward, setForward] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [mockCount, setMockCount] = useState(MOCK_MAX);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ItemStatus | "any">("any");
  const [openItem, setOpenItem] = useState("");
  const test = activeTest(w);
  const unfinished = (w.assessmentRuns || []).filter(
    (r) => r.submitted === undefined,
  );
  const mockPreview = useMemo(() => buildMock(w, mockCount), [w, mockCount]);
  const act = (fn: () => void) => {
    try {
      setError("");
      fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  function launch(
    title: string,
    kind: string,
    built: Built,
    runMode: "practice" | "test",
    timer: number,
    extras: RunExtras = {},
  ) {
    if (!built.items.length)
      throw new Error("No reviewed or verified questions match yet.");
    const items = built.items.map((p) => p.q);
    const next = startRun(
      w,
      { id: "quiz:" + kind, title, items, updated: Date.now() },
      runMode,
      items,
      timer,
      Date.now(),
      { origins: originsOf(built.items), profile: built.profile, ...extras },
    );
    change(next);
    setRunId(next.assessmentRuns!.at(-1)!.id);
  }
  if (runId && w.assessmentRuns?.some((r) => r.id === runId))
    return (
      <QuizRunner
        key={runId}
        w={w}
        runId={runId}
        change={change}
        openSource={openSource}
        openRun={setRunId}
        exit={() => setRunId("")}
      />
    );
  const cov = coverage(w);
  const evidence = domainEvidence(w);
  const placed = placedItems(w);
  const eligible = pool(w).length;
  const shown = placed
    .filter(
      (p) =>
        (statusFilter === "any" || p.status === statusFilter) &&
        (!query || p.q.prompt.toLowerCase().includes(query.toLowerCase())),
    )
    .slice(0, 40);
  const tabs: [Tab, string][] = [
    ["start", "Start"],
    ["coverage", "Coverage"],
    ["items", "Items"],
    ["evidence", "Evidence"],
  ];
  return (
    <>
      <div className="page-top">
        <span className="eyebrow">PRACTICE · EXAM · REVIEW</span>
        <h1>Practice quizzes</h1>
        <p>
          {eligible} reviewed or verified question{eligible === 1 ? "" : "s"}{" "}
          ready. Drafts, disputed and retired items never run.
        </p>
      </div>
      <div role="tablist" aria-label="Quiz sections" className="quiz-tabs">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "nav-active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {tab === "start" && (
        <>
          {!!unfinished.length && (
            <section className="panel" aria-label="Resume">
              <h2>Pick up where you left off</h2>
              {unfinished.map((r) => (
                <button key={r.id} onClick={() => setRunId(r.id)}>
                  Resume {r.title} · {r.mode === "test" ? "exam" : "instant"} ·
                  question {(r.position ?? 0) + 1} of {r.items.length}
                </button>
              ))}
            </section>
          )}
          <section className="panel">
            <h2>Quick quiz</h2>
            <div className="quiz-form">
              <label>
                Domain
                <select
                  aria-label="Quiz domain"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value as any)}
                >
                  <option value="all">
                    All NREMT domains (blueprint weighted)
                  </option>
                  {NREMT_DOMAINS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({d.low}–{d.high}%)
                    </option>
                  ))}
                  <option value="virginia">
                    Virginia and course-final items
                  </option>
                  {!!w.questionCollections?.length && (
                    <optgroup label="One collection">
                      {w.questionCollections.map((c) => (
                        <option key={c.id} value={"collection:" + c.id}>
                          {c.title} ({c.items.length})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              <label>
                Questions
                <input
                  type="number"
                  min="1"
                  max="200"
                  aria-label="Quiz length"
                  value={count}
                  onChange={(e) =>
                    setCount(Math.max(1, Number(e.target.value)))
                  }
                />
              </label>
              <label>
                Mix
                <select
                  aria-label="Quiz mix"
                  value={weighting}
                  onChange={(e) => setWeighting(e.target.value as any)}
                >
                  <option value="blueprint">NREMT domain weights</option>
                  <option value="format-mix">
                    Training format mix (45/25/15/8/7)
                  </option>
                  <option value="even">Even across what exists</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  aria-label="Starred only"
                  checked={starredOnly}
                  onChange={(e) => setStarredOnly(e.target.checked)}
                />
                Starred only ({pool(w, { starred: true }).length} ready)
              </label>
              <fieldset>
                <legend>Feedback</legend>
                <label className="check">
                  <input
                    type="radio"
                    name="quiz-mode"
                    checked={mode === "practice"}
                    onChange={() => setMode("practice")}
                  />
                  Instant: check each answer, see why
                </label>
                <label className="check">
                  <input
                    type="radio"
                    name="quiz-mode"
                    checked={mode === "test"}
                    disabled={!!test}
                    onChange={() => setMode("test")}
                  />
                  Exam: answers and rationales after submit
                </label>
              </fieldset>
              {mode === "test" && (
                <>
                  <label>
                    Time limit, minutes (0 = none)
                    <input
                      type="number"
                      min="0"
                      max="600"
                      aria-label="Time limit"
                      value={minutes}
                      onChange={(e) =>
                        setMinutes(Math.max(0, Number(e.target.value)))
                      }
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={forward}
                      onChange={(e) => setForward(e.target.checked)}
                    />
                    No going back after Next
                  </label>
                </>
              )}
            </div>
            <button
              className="primary"
              onClick={() =>
                act(() => {
                  const va = domain === "virginia";
                  const col = domain.startsWith("collection:")
                    ? domain.slice(11)
                    : "";
                  const built: Built = va
                    ? {
                        short: 0,
                        notes: [],
                        profile: {
                          kind: "custom",
                          scored: false,
                          reviewedFallbacks: 0,
                          note: "Virginia and course-final",
                        },
                        items: keepCases(
                          w,
                          placedItems(w)
                            .filter(
                              (p) =>
                                (!starredOnly || !!p.q.meta?.starred) &&
                                (p.jurisdiction === "virginia" ||
                                  p.target === "course-final") &&
                                (p.status === "reviewed" ||
                                  p.status === "verified"),
                            )
                            .slice(0, count),
                        ),
                      }
                    : col
                      ? buildPractice(
                          w,
                          { collectionId: col, starred: starredOnly },
                          count,
                          "even",
                        )
                      : buildPractice(
                          w,
                          domain === "all"
                            ? { nremtOnly: true, starred: starredOnly }
                            : {
                                domains: [domain as DomainId],
                                nremtOnly: true,
                                starred: starredOnly,
                              },
                          count,
                          weighting,
                        );
                  launch(
                    domain === "all"
                      ? "Mixed domains"
                      : domain === "virginia"
                        ? "Virginia and course final"
                        : col
                          ? w.questionCollections!.find((c) => c.id === col)!
                              .title
                          : DOMAIN_LABEL[domain as DomainId],
                    String(domain),
                    built,
                    mode,
                    mode === "test" ? minutes : 0,
                    mode === "test" && forward ? { nav: "forward" } : {},
                  );
                })
              }
            >
              Start quiz
            </button>
          </section>
          <section className="panel">
            <h2>Targeted practice</h2>
            <p className="muted">
              Picks questions you missed, reviews that are due and thin domains.
              It is a targeting rule from your own history, not an ability
              estimate.
            </p>
            <button
              onClick={() =>
                act(() =>
                  launch(
                    "Targeted practice",
                    "weak",
                    buildAdaptive(w, { nremtOnly: true }, count),
                    "practice",
                    0,
                  ),
                )
              }
            >
              Start targeted practice ({count})
            </button>
            <button
              onClick={() =>
                act(() => {
                  const due = pool(w).filter(
                    (p) =>
                      questionReview(w, p.q).isDue &&
                      (w.questionAttempts || []).some(
                        (a) => a.snapshot.id === p.q.id,
                      ),
                  );
                  launch(
                    "Due review",
                    "due",
                    {
                      items: keepCases(w, due.slice(0, count)),
                      short: 0,
                      notes: [],
                      profile: {
                        kind: "due",
                        scored: false,
                        reviewedFallbacks: 0,
                      },
                    },
                    "practice",
                    0,
                  );
                })
              }
            >
              Review what is due
            </button>
          </section>
          <section className="panel">
            <h2>Timed mock exam</h2>
            <p className="muted">
              {MOCK_MIN}–{MOCK_MAX} items in {MOCK_MINUTES} minutes, weighted by
              the NREMT test plan. Scored items are all or nothing. National,
              NREMT-targeted items only; drafts, disputed, retired and Virginia
              items are left out. No going back.
            </p>
            <label>
              Items
              <input
                type="number"
                min={MOCK_MIN}
                max={MOCK_MAX}
                aria-label="Mock exam length"
                value={mockCount}
                onChange={(e) => setMockCount(Number(e.target.value))}
              />
            </label>
            <ul
              className="quiz-facts"
              aria-label="Mock exam readiness of the bank"
            >
              <li>{mockPreview.items.length} questions can be drawn now</li>
              <li>
                {mockPreview.verified} verified,{" "}
                {mockPreview.profile.reviewedFallbacks} reviewed fallbacks
              </li>
              {mockPreview.excludedShape > 0 && (
                <li>
                  {mockPreview.excludedShape} multiple-response item(s) left
                  out: not 2 of 5 or 3 of 6
                </li>
              )}
              {mockPreview.thin.length > 0 && (
                <li>
                  Thin:{" "}
                  {mockPreview.thin.map((d) => DOMAIN_LABEL[d]).join(", ")}
                </li>
              )}
              {mockPreview.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <button
              className="primary"
              disabled={!!test || mockPreview.items.length < MOCK_MIN}
              onClick={() =>
                act(() =>
                  launch(
                    "Mock exam",
                    "mock",
                    mockPreview,
                    "test",
                    MOCK_MINUTES,
                    { nav: "forward" },
                  ),
                )
              }
            >
              Start mock exam ({mockPreview.items.length})
            </button>
            {test && (
              <p className="muted">
                An exam is already open. Resume and submit it first.
              </p>
            )}
          </section>
          <p>
            <button onClick={openQuestions}>
              Manage collections, drafts and imports
            </button>
          </p>
        </>
      )}
      {tab === "coverage" && (
        <section className="panel" aria-label="Coverage">
          <h2>Blueprint coverage</h2>
          <p className="muted">
            Counts of questions, not a readiness score. Virginia and
            course-final-only items are listed apart and never count toward
            NREMT coverage.
          </p>
          <table className="quiz-table">
            <caption>NREMT domains</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col">Exam weight</th>
                <th scope="col">Verified</th>
                <th scope="col">Reviewed</th>
                <th scope="col">Other</th>
              </tr>
            </thead>
            <tbody>
              {NREMT_DOMAINS.map((d) => (
                <tr key={d.id}>
                  <th scope="row">{d.label}</th>
                  <td>
                    {d.low}–{d.high}%
                  </td>
                  <td>{cov.byDomain[d.id].verified}</td>
                  <td>{cov.byDomain[d.id].reviewed}</td>
                  <td>{cov.byDomain[d.id].other}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">No domain set</th>
                <td>—</td>
                <td>{cov.untagged.verified}</td>
                <td>{cov.untagged.reviewed}</td>
                <td>{cov.untagged.other}</td>
              </tr>
              <tr>
                <th scope="row">Virginia (outside NREMT)</th>
                <td>—</td>
                <td>{cov.virginia.verified}</td>
                <td>{cov.virginia.reviewed}</td>
                <td>{cov.virginia.other}</td>
              </tr>
              <tr>
                <th scope="row">Course final only</th>
                <td>—</td>
                <td>{cov.courseFinalOnly.verified}</td>
                <td>{cov.courseFinalOnly.reviewed}</td>
                <td>{cov.courseFinalOnly.other}</td>
              </tr>
            </tbody>
          </table>
          <table className="quiz-table">
            <caption>Formats</caption>
            <thead>
              <tr>
                <th scope="col">Format</th>
                <th scope="col">Verified</th>
                <th scope="col">Reviewed</th>
                <th scope="col">Other</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(cov.byFormat) as ChoiceFormat[]).map((f) => (
                <tr key={f}>
                  <th scope="row">{FORMAT_LABEL[f]}</th>
                  <td>{cov.byFormat[f].verified}</td>
                  <td>{cov.byFormat[f].reviewed}</td>
                  <td>{cov.byFormat[f].other}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Domain by AAOS chapter</h3>
          {NREMT_DOMAINS.map((d) => {
            const cells = [...cov.grid]
              .filter(([k]) => k.startsWith(d.id + "|"))
              .map(([k, v]) => [Number(k.split("|")[1]), v] as const)
              .sort((a, b) => a[0] - b[0]);
            return (
              <p key={d.id}>
                <strong>{d.label}:</strong>{" "}
                {cells.length
                  ? cells
                      .map(([ch, v]) => `ch ${ch}: ${v.verified + v.reviewed}`)
                      .join(" · ")
                  : "no chapter-tagged questions"}
              </p>
            );
          })}
          {!!cov.unverifiable.length && (
            <div className="warning" role="note">
              <strong>Unverifiable.</strong> Missing facts are not counted as
              covered:
              <ul>
                {cov.unverifiable.map((u) => (
                  <li key={u.field}>
                    {u.count} NREMT item(s) have no {u.field}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="muted">
            {cov.drafts} draft question(s) wait in authoring drafts and are not
            counted.
          </p>
          <p className="muted">
            Blueprint midpoints used for sampling:{" "}
            {NREMT_DOMAINS.map((d) => `${DOMAIN_WEIGHT[d.id]}`).join(" / ")}{" "}
            (sum 99, normalized when drawing).
          </p>
        </section>
      )}
      {tab === "items" && (
        <section className="panel" aria-label="Items">
          <h2>Item status and audit</h2>
          <p className="muted">
            Promote, dispute or retire here. History and review schedules do not
            change when status changes.
          </p>
          <div className="row wrap">
            <label>
              Search
              <input
                aria-label="Search questions"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <label>
              Status
              <select
                aria-label="Status filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
              >
                <option value="any">Any status</option>
                {(["reviewed", "verified", "disputed", "retired"] as const).map(
                  (s) => (
                    <option key={s}>{s}</option>
                  ),
                )}
              </select>
            </label>
          </div>
          {shown.map((p) =>
            itemRow(p, openItem === p.q.id, () =>
              setOpenItem(openItem === p.q.id ? "" : p.q.id),
            ),
          )}
          {!placed.length && <p>No accepted questions yet.</p>}
          {placed.length > shown.length && (
            <p className="muted">Showing {shown.length}. Search to narrow.</p>
          )}
          <h3>Advisory checks across accepted questions</h3>
          <ul>
            {lintItems(placed.map((p) => p.q))
              .slice(0, 25)
              .map((f, i) => (
                <li key={i}>{f.message}</li>
              ))}
          </ul>
        </section>
      )}
      {tab === "evidence" && (
        <section className="panel" aria-label="Evidence">
          <h2>What your history shows</h2>
          <p className="muted">
            Separate claims, each with its own denominator. No readiness number
            or pass prediction: one learner cannot calibrate item difficulty.
          </p>
          <table className="quiz-table">
            <caption>By NREMT domain</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col">Questions seen</th>
                <th scope="col">Correct of attempts</th>
                <th scope="col">Sittings</th>
                <th scope="col">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {evidence.map((e) => (
                <tr key={e.domain}>
                  <th scope="row">{DOMAIN_LABEL[e.domain]}</th>
                  <td>
                    {e.seenItems} of {e.items}
                  </td>
                  <td>
                    {e.correct} of {e.attempts}
                  </td>
                  <td>{e.sittings}</td>
                  <td>{e.band}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Options nobody has chosen (single learner)</h3>
          {(() => {
            const rows = placed
              .map((p) => ({ p, u: distractorUsage(w, p.q) }))
              .filter((x) => x.u.attempts > 0);
            if (!rows.length) return <p>No attempts yet.</p>;
            return rows.slice(0, 30).map(({ p, u }) => (
              <p key={p.q.id}>
                <strong>{p.q.prompt.slice(0, 80)}</strong> · {u.attempts}{" "}
                attempts ·{" "}
                {u.assessed
                  ? u.rows
                      .filter((r) => !r.key && r.chosen === 0)
                      .map((r) => r.text)
                      .join(", ") || "every distractor was chosen at least once"
                  : "unassessed under 5 attempts"}
              </p>
            ));
          })()}
        </section>
      )}
    </>
  );
  function itemRow(p: Placed, open: boolean, toggle: () => void) {
    const q: ChoiceItem = p.q;
    return (
      <article className="quiz-item" key={p.q.id}>
        <div className="row between wrap">
          <div>
            <Rich
              text={
                q.prompt.length > 160 ? q.prompt.slice(0, 160) + "…" : q.prompt
              }
            />
            <p className="muted small">
              {statusOf(q)} · {FORMAT_LABEL[q.format]} ·{" "}
              {p.domain ? DOMAIN_LABEL[p.domain] : "no domain"} ·{" "}
              {p.jurisdiction}
              {q.meta?.audit?.accuracy === "conflicts"
                ? " · conflict noted"
                : ""}
            </p>
          </div>
          <button aria-expanded={open} onClick={toggle}>
            {open ? "Close" : "Review item"}
          </button>
        </div>
        {open && (
          <ItemMetaEditor
            q={q}
            edit={(meta) => act(() => change(setItemMeta(w, q.id, meta, true)))}
          />
        )}
      </article>
    );
  }
}
