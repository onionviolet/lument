import { useLayoutEffect, useRef } from "react";
import { ArrowRight, Star } from "lucide-react";
import { blankFor } from "../assessment";
import { FORMATS } from "../formats";
import { attemptPrint, recallOf, sameAsked, shuffledOptions, type ChoiceLesson, type ChoiceSession, type Revision } from "./course-file";
import { drawProbabilities, runDrawSimulation } from "./draw";
import OriginalSource from "./OriginalSource";
import "./choice.css";

interface Props {
  lesson: ChoiceLesson;
  session: ChoiceSession;
  revision: Revision;
  revisions: Revision[];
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

function Tickets({ lesson, session, change }: Props) {
  const model = lesson.model;
  if (model.kind !== "draw") return null;
  const { total, marked } = model;
  const returned = session.setting > 0;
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
      <p>
        How often will both tickets have stars? {marked} of {total} have stars.
      </p>
      <div className="row wrap">
        <button
          aria-pressed={!returned}
          onClick={() => change({ ...session, setting: -1 })}
        >
          Keep the first out
        </button>
        <button
          aria-pressed={returned}
          onClick={() => change({ ...session, setting: 1 })}
        >
          Put it back
        </button>
      </div>
      <div aria-live="polite">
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
  const printOf = (a: ChoiceSession["attempts"][number]) => attemptPrint(props.revisions, lesson.id, a);
  const isSeen = (q: typeof question) => session.attempts.some((a) => sameAsked(a, q, printOf));
  const fresh = questions.find((q) => !isSeen(q));
  const next = fresh ?? questions[session.attempts.length % questions.length];
  const recall = recallOf(session.attempts, question, checked, printOf);
  const shown = shuffledOptions(question.options, [lesson.id, question.id, recall.seen].join("|"));
  const selected = question.options.find((o) => o.id === session.answer);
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
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(session.phase);
  useLayoutEffect(() => {
    if (previous.current !== session.phase) heading.current?.focus();
    previous.current = session.phase;
  }, [session.phase]);
  const back = (setting = session.setting) =>
    change({
      ...session,
      phase: "worked",
      answer: undefined,
      assisted: !checked,
      setting,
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
  return (
    <section className="choice-lab" aria-label="Interactive lesson">
      <div className="rehearsal-card">
        <div className="rehearsal-card-bar">
          <h2 tabIndex={-1} ref={heading}>
            {worked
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
        {worked ? (
          model.kind === "timing" ? (
            <Timing
              hour={model.hour}
              offset={session.setting}
              set={(setting) => change({ ...session, setting })}
            />
          ) : model.kind === "draw" ? (
            <Tickets {...props} />
          ) : (
            <p>{model.example}</p>
          )
        ) : (
          <fieldset disabled={checked}>
            <legend>{question.prompt}</legend>
            {shown.map((o, index) => (
              <label key={o.id} data-picked={o.id === session.answer}>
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
        {!worked && (
          <p role="status">
            {checked &&
              (matched ? "Correct. " : "That choice doesn’t fit this case. ")}
            {session.assisted
              ? "Example or source opened · assisted"
              : checked
                ? recall.seen
                  ? `Seen before${recall.earlierAssisted ? ", after help" : ""}. Not counted as independent.${recall.edited ? " Edited since you answered. It counts as seen because its options and key are unchanged." : ""}`
                  : "Answered without help."
                : "Choose one answer."}
            {recall.seen > 0 && session.assisted && " · seen before"}
          </p>
        )}
      </div>
      <div className="rehearsal-controls">
        {worked ? (
          <button
            className="rehearsal-primary"
            onClick={() =>
              change({
                ...session,
                phase: "drill",
                question: next.id,
                answer: undefined,
                assisted: session.assisted,
              })
            }
          >
            {fresh
              ? session.attempts.length
                ? "Try another case"
                : "Try multiple choice"
              : "Repeat a case"}{" "}
            <ArrowRight size={17} aria-hidden />
          </button>
        ) : checked ? (
          <>
            <button onClick={() => back()}>Return to example</button>
            {!matched && selected?.setting && model.kind !== "worked" && (
              <button
                className="rehearsal-primary"
                onClick={() => back(selected.setting)}
              >
                Show when my choice fits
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
          {elsewhere.length > 0 &&
            ` · ${elsewhere.length} earlier on other ${elsewhere.length === 1 ? "revision" : "revisions"} (${elsewhere.filter((a) => a.assisted).length} assisted)`}
        </span>
      </div>
    </section>
  );
}
