import { useMemo, useState } from "react";
import type { Built } from "./emt";
import { EXAM_FORMATS, isKnown, type ExamProfile } from "./exam-profile";
import type { Workspace } from "./model";
import { buildRehearsal } from "./rehearsal";

// Practice › Questions with an exam profile chosen: preview and start a timed
// rehearsal built from the profile's parts (XR2, XR3). Parts the profile does not
// describe well enough are listed with the reason and are not filled in.
export default function RehearsalPanel({ w, profile, blocked, launch }: {
  w: Workspace;
  profile: ExamProfile;
  blocked: boolean;
  launch: (title: string, built: Built, minutes: number) => void;
}) {
  // One seed per visit keeps the preview and the started run the same.
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 31));
  const plan = useMemo(() => buildRehearsal(w, profile, { seed }), [w, profile, seed]);
  const minutes = isKnown(profile.durationMinutes) ? profile.durationMinutes.value : 0;
  const runnable = plan.built.items.length > 0;
  return (
    <section className="panel rehearsal" aria-label="Exam rehearsal">
      <h2>Rehearse {profile.title}</h2>
      <p className="muted">
        Reviewed and verified questions only, unseen first, then ones you missed. Drafts, disputed and retired questions never enter.
        {" "}{minutes ? `Timed for ${minutes} minutes, with answers after you submit.` : "The exam's duration is unknown, so the rehearsal is untimed. Answers come after you submit."}
        {plan.built.items.some((p) => p.q.format === "short-answer") && " You mark short answers against their rubric after you submit."}
      </p>
      <div className="quiz-table-wrap">
        <table className="quiz-table quiz-diagnostics">
          <caption>Rehearsal parts</caption>
          <thead><tr><th scope="col">Part</th><th scope="col">Format</th><th scope="col">Questions</th><th scope="col">Points</th></tr></thead>
          <tbody>
            {plan.parts.map((p) => {
              const part = profile.parts.find((x) => x.id === p.partId);
              const format = part && isKnown(part.format) ? EXAM_FORMATS[part.format.value] : "Unknown";
              return (
                <tr key={p.partId}>
                  <th scope="row">{p.label}</th>
                  <td data-label="Format">{format}</td>
                  {/* The reason a part is skipped is listed once, in the notes below. */}
                  <td data-label="Questions">{p.skipped ? <span className="exam-unknown">Skipped</span> : `${p.drawn} of ${p.wanted}`}</td>
                  <td data-label="Points">{p.points ?? <span className="exam-unknown">Unknown</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {plan.notes.length > 0 && <ul className="quiz-facts" aria-label="Rehearsal notes">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <button className="primary" disabled={blocked || !runnable} onClick={() => launch(`Rehearsal: ${profile.title}`, plan.built, minutes)}>
        Start rehearsal ({plan.built.items.length})
      </button>
      {!runnable && <p className="small">No reviewed question fits a runnable part yet. Fill in each part's format and count, or add reviewed questions to the profile's course.</p>}
    </section>
  );
}
