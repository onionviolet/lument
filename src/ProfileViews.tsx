import { useMemo, useState } from "react";
import { ITEM_STATUSES, type ChoiceFormat, type ItemStatus } from "./assessment";
import { FORMAT_LABEL } from "./emt";
import type { ExamProfile } from "./exam-profile";
import type { Workspace } from "./model";
import { NO_FILTER, profileCoverage, profileEvidence, profileItems, type GroupRow, type ItemFilter } from "./profile-views";
import { QuestionPager, questionPageStart } from "./QuestionPager";

// Coverage, Items and Evidence for a saved exam profile that is not the EMT preset
// (D3). The EMT profile keeps its blueprint views in Practice › Questions. These read
// the profile's course questions, parts, guide links and attempts, and show counts only.
type View = "coverage" | "items" | "evidence";
const VIEWS: [View, string][] = [["coverage", "Coverage"], ["items", "Items"], ["evidence", "Evidence"]];
const PAGE = 25;
const unknown = <span className="exam-unknown">Unknown</span>;
const when = (t: number) => new Date(t).toLocaleDateString();

function GroupTable({ caption, rows }: { caption: string; rows: GroupRow[] }) {
  return (
    <div className="quiz-table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className="quiz-table quiz-diagnostics">
        <caption>{caption}</caption>
        <thead><tr><th scope="col">Name</th><th scope="col">Reviewed</th><th scope="col">Other</th><th scope="col">Tried</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td data-label="Reviewed">{r.ready}</td>
              <td data-label="Other">{r.other}</td>
              <td data-label="Tried">{r.tried} of {r.ready}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={4}>No questions.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default function ProfileViews({ w, profile, openQuestions }: { w: Workspace; profile: ExamProfile; openQuestions: () => void }) {
  const [view, setView] = useState<View>("coverage");
  const [filter, setFilter] = useState<ItemFilter>(NO_FILTER);
  const [page, setPage] = useState(0);
  const coverage = useMemo(() => view === "coverage" ? profileCoverage(w, profile) : undefined, [view, w, profile]);
  const evidence = useMemo(() => view === "evidence" ? profileEvidence(w, profile) : undefined, [view, w, profile]);
  const items = useMemo(() => view === "items" ? profileItems(w, profile, filter) : [], [view, w, profile, filter]);
  const first = questionPageStart(page, items.length, PAGE);
  const shown = items.slice(first, first + PAGE);
  const [evidencePage, setEvidencePage] = useState(0);
  const evidenceFirst = questionPageStart(evidencePage, evidence?.questions.length ?? 0, PAGE);
  const set = (next: Partial<ItemFilter>) => { setFilter({ ...filter, ...next }); setPage(0); };
  const id = (v: View) => `profile-view-tab-${v}`;
  return (
    <section className="panel profile-views" aria-label={`${profile.title} views`}>
      <h2>{profile.title}: question views</h2>
      <p className="muted">Counts from this profile's questions, parts, guide links and attempts. They are not a readiness score or a pass estimate.</p>
      <div role="tablist" aria-label="Profile views" className="quiz-tabs workspace-tabs">
        {VIEWS.map(([v, label], index) => (
          <button key={v} role="tab" id={id(v)} aria-controls="profile-view-panel" aria-selected={view === v}
            tabIndex={view === v ? 0 : -1} className={view === v ? "nav-active" : ""} onClick={() => setView(v)}
            onKeyDown={(e) => {
              const next = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[e.key];
              if (next === undefined) return;
              e.preventDefault();
              setView(VIEWS[next][0]);
              document.getElementById(id(VIEWS[next][0]))?.focus();
            }}>{label}</button>
        ))}
      </div>
      <div role="tabpanel" id="profile-view-panel" aria-labelledby={id(view)}>
        {coverage && <>
          {coverage.notes.map((n) => <p key={n} className="muted">{n}</p>)}
          <p>
            {coverage.totals.ready} reviewed {coverage.totals.ready === 1 ? "question" : "questions"} ready, {coverage.totals.tried} tried.
            {" "}{coverage.totals.neededKnown > 0 && <>The parts with a known count need {coverage.totals.neededKnown}. </>}
            {coverage.totals.neededUnknownParts > 0 && <>{coverage.totals.neededUnknownParts} {coverage.totals.neededUnknownParts === 1 ? "part has" : "parts have"} no known count.</>}
          </p>
          <div className="quiz-table-wrap" role="region" aria-label="Coverage by part" tabIndex={0}>
            <table className="quiz-table quiz-diagnostics">
              <caption>By exam part</caption>
              <thead><tr><th scope="col">Part</th><th scope="col">Format</th><th scope="col">Needed</th><th scope="col">Reviewed</th><th scope="col">Tried</th></tr></thead>
              <tbody>
                {coverage.parts.map((p) => (
                  <tr key={p.partId}>
                    <th scope="row">{p.label}</th>
                    <td data-label="Format">{p.format === "Unknown" ? unknown : p.format}</td>
                    <td data-label="Needed">{p.needed === "unknown" ? unknown : p.needed}</td>
                    <td data-label="Reviewed">{p.ready === undefined ? <span className="exam-unknown">{p.reason}</span> : p.ready}</td>
                    <td data-label="Tried">{p.tried === undefined ? "" : `${p.tried} of ${p.ready}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">Parts that share a format count the same questions. Reviewed means reviewed or verified. Questions linked to a collected guide item are held out of rehearsals, so they count under Other.</p>
          {coverage.groups.map((g) => <GroupTable key={g.id} caption={g.caption} rows={g.rows} />)}
        </>}

        {view === "items" && <>
          <div className="row wrap">
            <label>Search<input aria-label="Search questions" value={filter.search} onChange={(e) => set({ search: e.target.value })} /></label>
            <label>Status
              <select aria-label="Status filter" value={filter.status} onChange={(e) => set({ status: e.target.value as ItemStatus | "any" })}>
                <option value="any">Any status</option>
                {ITEM_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label>Format
              <select aria-label="Format filter" value={filter.format} onChange={(e) => set({ format: e.target.value as ChoiceFormat | "any" })}>
                <option value="any">Any format</option>
                {(Object.keys(FORMAT_LABEL) as ChoiceFormat[]).map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
              </select>
            </label>
            <label>Guide
              <select aria-label="Guide filter" value={filter.guide} onChange={(e) => set({ guide: e.target.value as ItemFilter["guide"] })}>
                <option value="any">Linked or not</option>
                <option value="linked">Linked to a guide</option>
                <option value="unlinked">Not linked</option>
              </select>
            </label>
            <label>Tried
              <select aria-label="Tried filter" value={filter.tried} onChange={(e) => set({ tried: e.target.value as ItemFilter["tried"] })}>
                <option value="any">Tried or not</option>
                <option value="tried">Tried</option>
                <option value="untried">Not tried</option>
              </select>
            </label>
          </div>
          <div className="row wrap">
            <p role="status">{shown.length ? `Questions ${first + 1}–${first + shown.length} of ${items.length}` : "No questions match these filters."}</p>
            <QuestionPager label="Profile question pages" first={first} total={items.length} size={PAGE} onPage={setPage} />
          </div>
          {shown.length > 0 && (
            <div className="quiz-table-wrap" role="region" aria-label="Profile questions" tabIndex={0}>
              <table className="quiz-table quiz-diagnostics">
                <caption>Questions in this profile's course</caption>
                <thead><tr><th scope="col">Question</th><th scope="col">Status</th><th scope="col">Format</th><th scope="col">Guide section</th><th scope="col">Attempts</th></tr></thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">{r.prompt}</th>
                      <td data-label="Status">{r.status}</td>
                      <td data-label="Format">{r.format}</td>
                      <td data-label="Guide section">{r.guide}</td>
                      <td data-label="Attempts">{r.attempts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p><button onClick={openQuestions}>Manage collections, drafts and imports</button></p>
        </>}

        {evidence && <>
          <p>{evidence.totals.seen} of {evidence.totals.questions} questions tried. {evidence.totals.correct} correct of {evidence.totals.attempts} {evidence.totals.attempts === 1 ? "attempt" : "attempts"}.</p>
          <p className="muted small">Written answers count here once you have marked them against their rubric.</p>
          <div className="quiz-table-wrap" role="region" aria-label="Evidence by part" tabIndex={0}>
            <table className="quiz-table quiz-diagnostics">
              <caption>By exam part</caption>
              <thead><tr><th scope="col">Part</th><th scope="col">Format</th><th scope="col">Questions tried</th><th scope="col">Correct of attempts</th></tr></thead>
              <tbody>
                {evidence.parts.map((p) => (
                  <tr key={p.partId}>
                    <th scope="row">{p.label}</th>
                    <td data-label="Format">{p.format === "Unknown" ? unknown : p.format}</td>
                    <td data-label="Questions tried">{p.questions === undefined ? <span className="exam-unknown">{p.reason}</span> : `${p.seen} of ${p.questions}`}</td>
                    <td data-label="Correct of attempts">{p.questions === undefined ? "" : `${p.correct} of ${p.attempts}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row wrap">
            <p role="status">{evidence.questions.length ? `Tried questions ${evidenceFirst + 1}–${Math.min(evidenceFirst + PAGE, evidence.questions.length)} of ${evidence.questions.length}` : "No attempts on this profile's questions yet."}</p>
            <QuestionPager label="Evidence question pages" first={evidenceFirst} total={evidence.questions.length} size={PAGE} onPage={setEvidencePage} />
          </div>
          {evidence.questions.length > 0 && (
            <div className="quiz-table-wrap" role="region" aria-label="Evidence by question" tabIndex={0}>
              <table className="quiz-table quiz-diagnostics">
                <caption>By question, latest attempt first</caption>
                <thead><tr><th scope="col">Question</th><th scope="col">Part</th><th scope="col">Correct of attempts</th><th scope="col">Sittings</th><th scope="col">Latest result</th></tr></thead>
                <tbody>
                  {evidence.questions.slice(evidenceFirst, evidenceFirst + PAGE).map((q) => (
                    <tr key={q.id}>
                      <th scope="row">{q.prompt}</th>
                      <td data-label="Part">{q.part}</td>
                      <td data-label="Correct of attempts">{q.correct} of {q.attempts}</td>
                      <td data-label="Sittings">{q.sittings}</td>
                      <td data-label="Latest result">{q.last!.correct ? "Correct" : "Missed"}, {when(q.last!.time)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>}
      </div>
    </section>
  );
}
