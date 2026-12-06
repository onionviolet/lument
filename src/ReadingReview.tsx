import { useState } from "react";
import type { Course } from "./model";
import type { ReadingImport } from "./reading-intake";
import { Modal, useMediaUrl } from "./ui-core";
import { PreviewNote } from "./preview-note";

const READING_PREVIEW_CHARS = 1400;

export function ReadingTextPreview({ text }: { text: string }) {
  return (
    <details>
      <summary>Preview extracted text</summary>
      <p>{text.slice(0, READING_PREVIEW_CHARS)}</p>
      <PreviewNote total={text.length} shown={READING_PREVIEW_CHARS} />
    </details>
  );
}

type Pending = Extract<ReadingImport, { status: "pending" }>;

export function ReadingReview({ drafts, courses, decide }: {
  drafts: ReadingImport[];
  courses: Course[];
  decide: (id: string, accept: boolean) => void;
}) {
  const [selected, select] = useState<string>();
  const pending = drafts.filter((draft): draft is Pending => draft.status === "pending");
  const draft = pending.find((item) => item.id === selected);
  const course = courses.find((item) => item.id === draft?.courseId);
  const revision = draft?.source.revisions[0];
  const original = useMediaUrl(revision?.original);
  if (!pending.length) return null;
  function finish(accept: boolean) {
    if (!draft) return;
    decide(draft.id, accept);
    select(undefined);
  }
  return (
    <section className="panel" aria-label="Reading imports">
      <h2>Reading imports to review</h2>
      <ul>
        {pending.map((item) => (
          <li key={item.id}>
            <button className="quiet" onClick={() => select(item.id)}>
              Review {item.source.location}
            </button>
            {" · "}{courses.find((entry) => entry.id === item.courseId)?.title ?? "Course unavailable"}
          </li>
        ))}
      </ul>
      {draft && (
        <Modal title="Review reading import" close={() => select(undefined)}>
          <p><strong>{draft.source.location}</strong> · {revision?.extraction?.pages?.length} PDF pages · {course?.title ?? "Course unavailable"}</p>
          <ul>
            {draft.assignments.map((assignment, index) => (
              <li key={index}>
                <strong>{assignment.title}</strong> · {assignment.date} · {assignment.topic}
                <p>{assignment.scope && assignment.scope + " · "}PDF pp. {assignment.pdfPages}</p>
              </li>
            ))}
          </ul>
          {original && original !== "missing:" && <p><a href={original} download={revision?.name}>Download original PDF</a></p>}
          {original === "missing:" && <p role="alert">The original PDF is missing. Decline this import and queue the file again with a new request ID.</p>}
          {revision?.text && <ReadingTextPreview text={revision.text} />}
          {!!revision?.extraction?.warnings.length && <ul>{revision.extraction.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
          <div className="row wrap">
            <button onClick={() => select(undefined)}>Review later</button>
            <button onClick={() => finish(false)}>Decline import</button>
            <button className="primary" disabled={!course || !original || original === "missing:"} onClick={() => finish(true)}>Save PDF and assignments</button>
          </div>
        </Modal>
      )}
    </section>
  );
}
