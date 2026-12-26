import type { Refusable } from "../useWorkspace";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { submitRun } from "../assessment";
import { DOMAIN_LABEL, type Placed } from "../emt";
import { displayOptions, FORMATS } from "../formats";
import type { Workspace } from "../model";
import { AgentCheckedBadge, isAgentChecked } from "../agent-checked";
import { examples } from "../QuestionTypeExplorer";
import { practiceProgress } from "../quiz-practice";
import QuizRunner from "../QuizRunner";
import { toHash } from "../routes";
import { MediaImage, Rich } from "../ui";
import { DeskFrame, type DeskCourseProps, useCategoryEdgeScroll } from "./DeskFrame";
import { isWideDrill, returnToSpot, type ReadingSpot } from "./drill";
import { captureTypeSpot, courseQuestionTypes, startTypePractice, typePracticeCollectionId } from "./question-types";

type Props = DeskCourseProps & { w: Workspace; change: (w: Workspace) => Refusable; openingSpot: string | null };

export function TypeDesk({ w, change, openingSpot, ...frame }: Props) {
  const course = frame.course;
  const types = useMemo(() => courseQuestionTypes(w, course.id), [w, course.id]);
  const [spot, setSpot] = useState(openingSpot);
  const current = types.find(type => type.format === spot) ?? types[0];
  const format = current?.format;
  const label = format && FORMATS[format].label;
  const example = examples.find(e => e.format === format);
  const [shelfOpen, setShelfOpen] = useState(false);
  const [runId, setRunId] = useState<string>();
  const [error, setError] = useState("");
  const reader = useRef<HTMLElement>(null);
  const panel = useRef<HTMLElement>(null);
  const origin = useRef<ReadingSpot | null>(null);
  const run = runId && w.assessmentRuns?.find(r => r.id === runId);
  const unfinished = format && w.assessmentRuns?.find(r => r.collectionId === typePracticeCollectionId(course.id, format) && r.submitted === undefined);
  const scrollKey = `lumen.desk.scroll.${encodeURIComponent(course.id)}:${format}`;
  useCategoryEdgeScroll(panel, run ? format : undefined);

  useLayoutEffect(() => {
    const params = new URLSearchParams({ course: course.id });
    if (format) params.set("spot", format);
    history.replaceState(history.state, "", "#desk&" + params);
    let scroll = 0;
    try {
      localStorage.setItem("lumen.desk.place", params.toString());
      scroll = Number(localStorage.getItem(scrollKey)) || 0;
    } catch { /* The URL still identifies the type. */ }
    if (reader.current) reader.current.scrollTop = scroll;
  }, [course.id, format, scrollKey]);

  useLayoutEffect(() => {
    if (!runId && reader.current && origin.current) {
      returnToSpot(reader.current, origin.current);
      origin.current = null;
    }
  }, [runId]);

  function start() {
    if (!format || !reader.current || runId) return;
    try {
      const place = captureTypeSpot(reader.current);
      if (!place) return;
      const next = unfinished ? w : startTypePractice(w, course, format);
      if (!unfinished && change(next) === false) return;
      origin.current = place;
      setRunId(unfinished?.id ?? next.assessmentRuns!.at(-1)!.id);
      setShelfOpen(false);
      setError("");
    } catch (e) { setError(String(e)); }
  }

  function finish(next = w) {
    if (!runId) return;
    change(submitRun(next, runId));
    setRunId(undefined);
  }

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (runId && e.key === "Escape") { e.preventDefault(); finish(); }
      else if (!runId && e.key.toLowerCase() === "d" &&
        !(e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]")) {
        e.preventDefault(); start();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  const progress = current && practiceProgress(w, current.questions);
  const action = unfinished ? "Resume practice" : "Drill this type";
  return <DeskFrame {...frame} section="Question types" spot={label} drilling={!!run} wide={!!run && isWideDrill(format)}
    shelfOpen={shelfOpen} setShelfOpen={setShelfOpen} sheetOpen={!!run} shelf={<>
      <p className="desk-shelf-head">Question types</p>
      <ul>{types.map(type => <li key={type.format}>
        <a href={"#desk&" + new URLSearchParams({ course: course.id, spot: type.format })}
          aria-current={type.format === format ? "true" : undefined} onClick={e => {
            e.preventDefault(); setSpot(type.format); setShelfOpen(false); setError("");
          }}>
          {FORMATS[type.format].label} <span>{type.questions.length}</span>
        </a>
      </li>)}</ul>
    </>}>
    <main className="desk-read" ref={reader} inert={!!run} onScroll={e => {
      if (!run) {
        try { localStorage.setItem(scrollKey, String(e.currentTarget.scrollTop)); } catch { /* Optional bookmark. */ }
      }
    }}>
      {current ? <article key={format} className="desk-type-reading">
        <h1 id={"type-" + format} tabIndex={-1} className="desk-type-anchor">{label}</h1>
        {example && <>
          <p>{example.action}</p>
          <h2>Worked variations</h2>
          {example.variants.map(([title, prompt, detail, choices, answer], index) =>
            <section className="panel desk-type-anchor" id={`variation-${format}-${index}`} key={title} tabIndex={-1}>
              <h3>{title}</h3><p>{prompt}</p><p>{choices}</p>
              <details><summary>Show worked example</summary><p>{detail}</p><p>{answer}</p></details>
            </section>)}
        </>}
        <h2>Course questions</h2>
        <ol className="desk-ways">{current.questions.map(({ q, domain, collection }) =>
          <CourseQuestion key={q.id} q={q} domain={domain} collection={collection} />)}</ol>
      </article> : <><h1>Question types</h1><p>File a reviewed question collection in this course to practice here.</p></>}
    </main>
    <aside ref={panel} className="desk-panel" aria-label={run ? "Drill" : "This spot"}>
      {error && <p role="alert">{error}</p>}
      {run ? <QuizRunner compact w={w} runId={run.id} change={next => {
        if (next.assessmentRuns?.find(r => r.id === run.id)?.submitted !== undefined) finish(next);
        else change(next);
      }} leaveLabel={`Back to ${label}`} exit={() => finish()}
        openSource={(sourceId, sourceRevision, sourcePage) => window.open(toHash({ page: "sources", sourceId, sourceRevision, sourcePage }), "_blank", "noopener")}
        openRun={quizRunId => window.open(toHash({ page: "quiz", quizRunId }), "_blank", "noopener")} />
      : current && progress && <>
        <div className="desk-phone-bar"><span>{label}</span>
          <button className="primary desk-quick-drill" onClick={start}>{action}</button>
        </div>
        <div className="desk-explore"><h2>{label}</h2>
          <p>{progress.items} reviewed · {progress.tried} tried</p>
          <button className="primary desk-drill" onClick={start}>{action} <kbd>D</kbd></button>
        </div>
      </>}
    </aside>
  </DeskFrame>;
}

// The question objects stay stable while the learner types and checks answers in the panel.
const CourseQuestion = memo(function CourseQuestion({ q, domain, collection }: Pick<Placed, "q" | "domain" | "collection">) {
  return <li id={"question-" + q.id} className="desk-type-anchor" tabIndex={-1}>
    <p className="desk-way-head">{domain ? DOMAIN_LABEL[domain] : collection}{isAgentChecked(q) && <AgentCheckedBadge />}</p>
    {q.case && <Rich text={q.case.text} />}
    <Rich text={q.prompt} />
    {q.image && <MediaImage className="quiz-image" value={q.image.src} alt={q.image.alt} />}
    {q.rows && <p>{q.rows.map(row => row.text).join(" · ")}</p>}
    {FORMATS[q.format].family !== "typed" && <p className="muted">{displayOptions(q).map(o => o.text).join(" · ")}</p>}
  </li>;
});
