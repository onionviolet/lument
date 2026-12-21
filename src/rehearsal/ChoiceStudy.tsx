import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Star } from "lucide-react";
import { blankFor } from "../assessment";
import { FORMATS } from "../formats";
import { timingPair, attemptPrint, nextCase, recallOf, shuffledOptions, type ChoiceLesson, type ChoiceSession, type Revision } from "./course-file";
import { drawComparison, drawProbabilities, runDrawSimulation } from "./draw";
import OriginalSource from "./OriginalSource";
import "./choice.css";

interface Props {
  lesson: ChoiceLesson;
  session: ChoiceSession;
  revision: Revision;
  revisions: Revision[];
  latest: Revision;
  change: (session: ChoiceSession) => void;
}

function Timing({
  hour,
  offset,
  set,
}: {
  hour: number;
  offset: number;
  set: (value: number) => void;
}) {
  const late = offset < 0;
  const word = late ? "才" : offset ? "就" : "";
  const expectation = hour + offset;
  const hours = [
    "",
    "一",
    "两",
    "三",
    "四",
    "五",
    "六",
    "七",
    "八",
    "九",
    "十",
  ];
  return (
    <div className="timing-lab">
      <p>Keep the arrival at {hour}:00. When did you expect me?</p>
      <div aria-live="polite">
        <p className="timing-line" lang="zh-Hans">
          我{hours[hour]}点<mark>{word}</mark>到{offset > 0 ? "了" : ""}。
        </p>
        <p>
          {late
            ? "I didn’t arrive until "
            : offset
              ? "I was already there by "
              : "I arrived at "}
          {hour}:00.
        </p>
      </div>
      <div className="timing-track" role="group" aria-label="Choose the expected hour">
        {[-2, -1, 0, 1, 2].map((n) => (
          <button
            key={n}
            aria-pressed={offset === n}
            onClick={() => set(n)}
          >
            <span>{hour + n}:00</span>
            <small>{n === 0 ? (offset === 0 ? "Actual · Expected" : "Actual") : offset === n ? "Expected" : ""}</small>
          </button>
        ))}
      </div>
      <input
        aria-label="Expected hour"
        type="range"
        value={expectation}
        min={hour - 2}
        max={hour + 2}
        aria-valuetext={expectation + ":00"}
        onChange={(e) => set(e.currentTarget.valueAsNumber - hour)}
      />
      <p className="lab-insight" aria-live="polite">
        {offset ? (
          <>
            <strong>{late ? "才 · cái" : "就 · jiù"}</strong> makes {hour}:00
            sound {late ? "late" : "early"}. You expected {expectation}:00, so I
            arrived {Math.abs(offset)}{" "}
            {Math.abs(offset) === 1 ? "hour" : "hours"}{" "}
            {late ? "later" : "earlier"} than expected.
          </>
        ) : (
          "Right on time. Here the speaker simply reports the hour, without emphasizing early or late."
        )}
      </p>
    </div>
  );
}

function Tickets({ lesson, session, change, comparison }: Props & {
  comparison?: ReturnType<typeof drawComparison>;
}) {
  if (lesson.model.kind !== "draw") return null;
  const model = comparison ? { ...lesson.model, ...comparison } : lesson.model;
  const setRule = (rule: -1 | 1) => change(comparison
    ? { ...session, comparisonRule: rule }
    : { ...session, setting: rule });
  const { total, marked } = model;
  const returned = (session.comparisonRule ?? session.setting) > 0;
  const mode = returned ? "withReplacement" : "withoutReplacement";
  const { numerator, denominator } = drawProbabilities(model)[mode];
  const run = runDrawSimulation(model, 100);
  const draw = run.trials[session.trial - 1];
  const ticket = (n: number) => (
    <span className="lab-ticket">
      {n <= marked && <Star aria-hidden size={19} fill="currentColor" />} #{n} ·{" "}
      {n <= marked ? "star" : "plain"}
    </span>
  );
  return (
    <div className="ticket-lab">
      {comparison ? <p>{lesson.questions.find(q => q.id === session.question)?.prompt}</p> :
        <p>How often will both tickets have stars? {marked} of {total} have stars.</p>}
      <div className="row wrap">
        <button
          aria-pressed={!returned}
          onClick={() => setRule(-1)}
        >
          Keep the first out
        </button>
        <button
          aria-pressed={returned}
          onClick={() => setRule(1)}
        >
          Put it back
        </button>
      </div>
      <div aria-live="polite">
        {comparison && <p><strong>
          {session.comparisonRule === comparison.correctRule ? "The question asks for this rule." : "Your choice fits this rule."}
        </strong></p>}
        <p className="ticket-equation">
          {marked}/{total} × {returned ? marked : marked - 1}/
          {returned ? total : total - 1} ={" "}
          <mark>
            {numerator}/{denominator}
          </mark>
        </p>
        <p>
          After a first star,{" "}
          {returned
            ? "all " + total + " tickets go into the second draw."
            : "one star is gone. Only " + (total - 1) + " tickets remain."}
        </p>
      </div>
      <div className="lab-insight">
        <strong>{run[mode]} double stars in 100 simulated pairs</strong>
        <div className="ticket-grid" aria-hidden>
          {run.trials.map((t, i) => (
            <span
              key={i}
              data-hit={
                t.first <= marked &&
                (returned ? t.secondReturned : t.secondKept) <= marked
              }
              data-active={session.trial === i + 1}
            />
          ))}
        </div>
        <div className="row wrap" aria-live="polite">
          Pair {session.trial} {ticket(draw.first)}{" "}
          <ArrowRight aria-hidden size={16} />
          {ticket(returned ? draw.secondReturned : draw.secondKept)}
        </div>
        <input
          type="range"
          aria-label="Inspect pair"
          min={1}
          max={100}
          value={session.trial}
          onChange={(e) =>
            change({ ...session, trial: e.currentTarget.valueAsNumber })
          }
        />
      </div>
    </div>
  );
}

export default function ChoiceStudy(props: Props) {
  const { lesson, revision, session, change } = props;
  const { model, questions } = lesson;
  const worked = session.phase === "worked";
  const checked = session.phase === "checked";
  const question = questions.find((q) => q.id === session.question)!;
  const prior = session.attempts.filter((a) => a.revision === revision.id);
  const elsewhere = session.attempts.filter((a) => a.revision !== revision.id);
  const earlierRevisions = new Set(elsewhere.map(a => a.revision)).size;
  const printOf = (a: ChoiceSession["attempts"][number]) => attemptPrint(props.revisions, lesson.id, a);
  // The next case comes from the latest accepted version, even straight from an older answer.
  const newer = props.latest.file.lessons.find(l => l.id === lesson.id);
  const upcoming = newer?.kind === "choice" ? { revision: props.latest, lesson: newer } : { revision, lesson };
  const next = nextCase(upcoming.lesson, session, props.revisions);
  const recall = recallOf(session.attempts, question, checked, printOf);
  const shown = shuffledOptions(question.options, [lesson.id, question.id, recall.seen].join("|"));
  const selected = question.options.find((o) => o.id === session.answer);
  const comparison = checked && model.kind === "draw"
    ? drawComparison(question.options.find(o => o.id === question.key), selected)
    : undefined;
  const timing = checked && model.kind === "timing" && selected?.setting && selected.id !== question.key
    ? timingPair(question) : undefined;
  const expected = session.timingChoice;
  const comparing = !!(comparison && session.comparisonRule || timing && expected);
  const spec = FORMATS["single-choice"];
  const item = {
    ...blankFor("single-choice", {
      id: lesson.source,
      title: lesson.title,
      revision: revision.id,
      excerpt: question.prompt,
    }),
    id: question.id,
    prompt: question.prompt,
    key: [question.key],
    options: shown.map((o) => ({
      id: o.id,
      text: o.label,
      rationale: o.rationale,
    })),
  };
  const answer = selected ? [selected.id] : [];
  const matched = checked && spec.grade(item, answer);
  const lab = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const view = comparing ? "comparison" : session.phase;
  const previous = useRef(view);
  const [compactReview, setCompactReview] = useState(false);
  const otherChoices = compactReview && view === "checked"
    ? shown.filter(o => o.id !== session.answer && o.id !== question.key)
    : [];
  useLayoutEffect(() => {
    const changed = previous.current !== view;
    previous.current = view;
    const panel = lab.current;
    if (view !== "checked") setCompactReview(false);
    if (!panel || !window.matchMedia("(min-width: 701px)").matches) {
      if (changed) heading.current?.focus();
      return;
    }
    // On open or reload, reveal the example and practice action together
    // without moving focus off the lesson picker. Leave tall examples at the top.
    const bounds = panel.getBoundingClientRect();
    const fits = bounds.height <= window.innerHeight - 32;
    if (!changed && view === "worked") {
      if (fits && bounds.bottom > window.innerHeight - 16) panel.scrollIntoView({ block: "nearest" });
      return;
    }
    const saved = panel.querySelector<HTMLInputElement>("fieldset:enabled input:checked");
    (saved ?? heading.current)?.focus({ preventScroll: true });
    // Measure the whole review before folding anything. Keep both explanations
    // that resolve a miss next to the question, even if the key was shuffled last.
    if (view === "checked" && !fits) setCompactReview(true);
    panel.scrollIntoView({ block: fits ? "nearest" : "start" });
  }, [view]);
  const back = (setting = session.setting) =>
    change({
      ...session,
      phase: "worked",
      answer: undefined,
      assisted: !checked,
      setting,
    });
  const ask = () => change({
    ...session,
    revision: upcoming.revision.id,
    phase: "drill",
    question: next.question.id,
    answer: undefined,
    timingChoice: undefined,
    comparisonRule: undefined,
    assisted: session.phase === "worked" && session.assisted,
  });
  function check() {
    if (!selected || checked) return;
    change({
      ...session,
      phase: "checked",
      attempts: [
        ...session.attempts,
        {
          revision: revision.id,
          question: question.id,
          answer: selected.id,
          assisted: session.assisted,
        },
      ],
    });
  }
  // Number keys pick and Enter checks or moves on, as in quizzes and the desk.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey ||
          document.querySelector("dialog[open]") || comparing || worked) return;
      const target = event.target instanceof HTMLElement ? event.target : undefined;
      // Buttons, pickers and text boxes keep their own keys.
      if (target?.closest("button, a, summary, select, textarea, input:not([type=radio]):not([type=range])")) return;
      const picked = /^[1-8]$/.test(event.key) ? Number(event.key) - 1 : -1;
      if (!checked && picked >= 0 && picked < shown.length) {
        event.preventDefault();
        change({ ...session, answer: shown[picked].id });
      } else if (event.key === "Enter" && (checked || selected)) {
        event.preventDefault();
        if (!checked) check();
        else if (matched) ask();
        else back();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <section ref={lab} className="choice-lab" aria-label="Interactive lesson">
      <div className="rehearsal-card">
        <div className="rehearsal-card-bar">
          <h2 tabIndex={-1} ref={heading}>
            {comparing ? timing ? "Change the expected time" : "Compare the two rules" : worked
              ? "Worked example"
              : checked
                ? "Answer review"
                : "Multiple choice"}
          </h2>
          <OriginalSource
            revision={revision}
            citation={lesson.source}
            assist={() => {
              if (session.phase === "drill" && !session.assisted)
                change({ ...session, assisted: true });
            }}
          />
        </div>
        {timing && expected ? (
          <div className="timing-lab">
            <p>{question.prompt}</p>
            <div aria-live="polite">
              <p className="timing-line" lang="zh-Hans">
                {timing.prefix}<mark>{expected === "earlier" ? "才" : expected === "later" ? "就" : ""}</mark>{timing.verb}{expected === "later" ? "了" : ""}。
              </p>
              <p>Actual time {timing.times.actual} · Expected {timing.times[expected]}</p>
            </div>
            <div className="timing-track timing-pair" role="group" aria-label="Change the expected time">
              {(["earlier", "actual", "later"] as const).map(t => (
                <button key={t} aria-pressed={expected === t} onClick={() => change({ ...session, timingChoice: t })}>
                  Expect {timing.times[t]}
                </button>
              ))}
            </div>
            <p className="lab-insight" aria-live="polite">
              {expected === timing.original ? "In the question, " : "With this change, "}
              {expected === "earlier" ? "the wait ran long. 才 emphasizes the delay."
                : expected === "later" ? "it happened early. 就 emphasizes how soon it happened."
                  : "it happened on time. Neither word is needed."}
            </p>
          </div>
        ) : comparing ? <Tickets {...props} comparison={comparison} /> : worked ? (
          model.kind === "timing" ? (
            <Timing
              hour={model.hour}
              offset={session.setting}
              set={(setting) => change({ ...session, setting })}
            />
          ) : model.kind === "draw" ? (
            <Tickets {...props} />
          ) : (
            <p className="worked-text">{model.example}</p>
          )
        ) : (
          <fieldset disabled={checked}>
            <legend>{question.prompt}</legend>
            {shown.map((o, index) => otherChoices.includes(o) ? null : (
              <label key={o.id} data-picked={o.id === session.answer}
                data-verdict={!checked ? undefined : o.id === question.key ? "right" : o.id === session.answer ? "wrong" : undefined}>
                <input
                  type="radio"
                  name="file-answer"
                  checked={o.id === session.answer}
                  onChange={() =>
                    change({
                      ...session,
                      answer: spec.pick(item, answer, index)?.[0],
                    })
                  }
                />
                <span>
                  {o.label}
                  {checked && o.id === question.key && " · Correct"}
                  {checked && o.id === session.answer && " · Your choice"}
                  {checked && <small>{o.rationale}</small>}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {!worked && !comparing && (
          <p role="status">
            {checked &&
              (matched ? "Correct. " : "That choice doesn’t fit this case. ")}
            {session.assisted
              ? "Example or source opened · assisted"
              : checked
                ? recall.seen
                  ? `Seen before${recall.earlierAssisted ? ", after help" : ""}. Not counted as independent.${recall.edited ? " Edited since you answered. It counts as seen because its options and key are unchanged." : ""}`
                  : recall.expanded
                    ? `Same calculation with more choices.${recall.earlierAssisted ? " Previously tried with help." : ""} Not counted as independent.`
                    : "Answered without help."
                : selected ? "Answer selected. Ready to check." : "Choose one answer."}
            {recall.seen > 0 && session.assisted && " · seen before"}
          </p>
        )}
      </div>
      <div className="rehearsal-controls">
        {comparing ? (
          <button className="rehearsal-primary" onClick={() => change({ ...session, comparisonRule: undefined, timingChoice: undefined })}>
            Back to answer review
          </button>
        ) : worked ? (
          <button className="rehearsal-primary" onClick={ask}>
            {next.kind === "fresh"
              ? session.attempts.length
                ? "Try another case"
                : "Try multiple choice"
              : next.kind === "retry" ? "Retry a missed case" : "Repeat a case"}{" "}
            <ArrowRight size={17} aria-hidden />
          </button>
        ) : checked ? (
          <>
            {/* A miss goes by way of the worked example; a right answer goes straight on. */}
            <button className="rehearsal-primary" onClick={() => matched ? ask() : back()}>
              Next case <ArrowRight size={17} aria-hidden />
            </button>
            <button onClick={() => back()}>Return to example</button>
            {!matched && selected?.setting && model.kind !== "worked" && (
              <button
                onClick={() => timing
                  ? change({ ...session, timingChoice: selected.setting === -1 ? "earlier" : "later" })
                  : comparison
                  ? change({ ...session, comparisonRule: selected.setting })
                  : back(selected.setting)}
              >
                {!timing && !comparison ? "Compare the lesson example" : "Show when my choice fits"}
              </button>
            )}
          </>
        ) : (
          <>
            <button
              className="rehearsal-primary"
              disabled={!spec.complete(item, answer)}
              onClick={check}
            >
              Check answer
            </button>
            <button onClick={() => back()}>Review example with help</button>
          </>
        )}
        <span>
          {prior.length} {prior.length === 1 ? "check" : "checks"} on this
          revision · {prior.filter((a) => a.assisted).length} assisted
          {next.retry > 0 && ` · ${next.retry} to retry`}
          {elsewhere.length > 0 &&
            ` · ${elsewhere.length} ${elsewhere.length === 1 ? "check" : "checks"} on ${earlierRevisions} earlier ${earlierRevisions === 1 ? "revision" : "revisions"} (${elsewhere.filter((a) => a.assisted).length} assisted)`}
        </span>
      </div>
      {otherChoices.length > 0 && (
        <details className="choice-others">
          <summary>Why the other {otherChoices.length === 1 ? "choice" : "choices"} didn’t fit ({otherChoices.length})</summary>
          <dl>
            {otherChoices.map(o => (
              <div key={o.id}>
                <dt>{o.label}</dt>
                <dd>{o.rationale}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}
