import { assignmentKey, readingStart, type OpenSource } from "./reading-intake";
import { readPdfResume } from "./pdf-resume";
import { ReadingProgress } from "./ReadingProgress";
import { useState } from "react";
import { id, type Note, type Source } from "./model";
import {
  importReadingRows,
  isStudyAid,
  localClassDate,
  readingItemKey,
  readingSections,
  validReadingSchedule,
  type ReadingDay,
  type ReadingItem,
} from "./reading-schedule";

export function CourseReadingSchedule({
  days,
  courseId,
  sources,
  notes,
  save,
  read,
  openNote,
}: {
  days: ReadingDay[];
  courseId: string;
  sources: Source[];
  notes: Note[];
  save: (days: ReadingDay[]) => void;
  read: OpenSource;
  openNote: (note: Note) => void;
}) {
  const [editing, setEditing] = useState<ReadingDay>();
  const [newKind, setNewKind] = useState<ReadingItem["kind"]>("source");
  const [importText, setImportText] = useState("");
  const [message, setMessage] = useState("");
  const today = localClassDate();

  function edit(day: ReadingDay) {
    setMessage("");
    setEditing(day);
    setNewKind("source");
  }

  function saveDay(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const day = { ...editing, topic: editing.topic.trim() };
    const next = days.some((item) => item.id === day.id)
      ? days.map((item) => (item.id === day.id ? day : item))
      : [...days, day];
    if (!day.items.length || !validReadingSchedule(next)) {
      setMessage(
        "Enter a unique date and topic, and check the title and destination of each item.",
      );
      return;
    }
    save(next);
    setEditing(undefined);
    setMessage("Reading group saved.");
  }

  function importRows(event: React.FormEvent) {
    event.preventDefault();
    try {
      const next = importReadingRows(
        importText,
        days,
        (kind, title) => {
          const matches = (kind === "source" ? sources : notes).filter(
            (item) => item.title === title,
          );
          return matches.length === 1 ? matches[0].id : undefined;
        },
        id,
      );
      save(next);
      setImportText("");
      setMessage("Schedule imported.");
    } catch (error) {
      setMessage((error as Error).message);
    }
  }

  function renderItem(day: ReadingDay, item: ReadingItem, index: number) {
    const source =
      item.kind === "source"
        ? sources.find((entry) => entry.id === item.target)
        : undefined;
    const note =
      item.kind === "note"
        ? notes.find((entry) => entry.id === item.target)
        : undefined;
    const external = item.kind === "link" || item.kind === "aid";
    const selection = { courseId, assignmentId: assignmentKey(day, item) };
    const revision = source?.revisions.find((rev) => rev.id === (item.revision ?? source.current));
    const pageCount = revision?.extraction?.pages?.length;
    const resume =
      source && revision && pageCount
        ? readPdfResume(courseId, source.id, revision.id, pageCount, selection.assignmentId)
        : undefined;
    const start = readingStart(item, pageCount ?? 0);
    return (
      <li key={readingItemKey(item)}>
        <div>
          {external ? (
            <a href={item.target} target="_blank" rel="noreferrer">
              {item.title} ↗
            </a>
          ) : (
            <button
              className="quiet"
              disabled={!revision && !note}
              onClick={() => {
                if (source && revision)
                  read(source.id, revision.id, resume?.page ?? start, selection);
                if (note) openNote(note);
              }}
            >
              {item.title}
            </button>
          )}
          {!external && !source && !note && (
            <small>Saved item unavailable</small>
          )}
          {item.scope && <p>{item.scope}</p>}
          {source && !item.done && (
            <ReadingProgress scope={item.scope} pages={pageCount} resume={resume?.page} />
          )}
          {source && revision && resume && (
            <div className="row wrap schedule-resume">
              <button
                onClick={() => read(source.id, revision.id, resume.page, selection)}
              >
                Resume at PDF p. {resume.page}
              </button>
              {resume.page !== (start ?? 1) && (
                <button
                  className="quiet"
                  onClick={() =>
                    read(source.id, revision.id, start ?? 1, selection)
                  }
                >
                  Start of assignment
                </button>
              )}
            </div>
          )}
        </div>
        {!isStudyAid(item) && (
          <label className="check">
            <input
              type="checkbox"
              checked={!!item.done}
              aria-label={`Mark ${item.title} as read`}
              onChange={(event) => {
                const done = event.target.checked;
                save(
                  days.map((group) =>
                    group.id === day.id
                      ? {
                          ...group,
                          items: group.items.map((entry, at) =>
                            at === index ? { ...entry, done } : entry,
                          ),
                        }
                      : group,
                  ),
                );
              }}
            />
            Read
          </label>
        )}
      </li>
    );
  }

  return (
    <div className="course-reading-schedule">
      <div className="row between wrap">
        <h2>Reading schedule</h2>
        <button
          className="primary"
          onClick={() => edit({ id: id(), date: today, topic: "", items: [] })}
        >
          Add reading group
        </button>
      </div>
      {editing && (
        <form className="panel reading-group-editor" onSubmit={saveDay}>
          <h3>
            {days.some((day) => day.id === editing.id)
              ? "Edit reading group"
              : "New reading group"}
          </h3>
          <div className="row wrap">
            <label>
              Class date{" "}
              <input
                type="date"
                value={editing.date}
                onChange={(e) =>
                  setEditing({ ...editing, date: e.target.value })
                }
              />
            </label>
            <label>
              Topic{" "}
              <input
                required
                value={editing.topic}
                onChange={(e) =>
                  setEditing({ ...editing, topic: e.target.value })
                }
              />
            </label>
          </div>
          {editing.items.map((item, index) => {
            const update = (patch: Partial<ReadingItem>) =>
              setEditing({
                ...editing,
                items: editing.items.map((entry, at) =>
                  at === index ? { ...entry, ...patch } : entry,
                ),
              });
            const choices =
              item.kind === "source"
                ? sources
                : item.kind === "note"
                  ? notes
                  : undefined;
            return (
              <fieldset key={index}>
                <legend>
                  {isStudyAid(item) ? "Study aid" : "Reading"} {index + 1}
                </legend>
                {choices ? (
                  <label>
                    Saved item
                    <select
                      required
                      value={item.target}
                      onChange={(e) => {
                        const selected = choices.find(
                          (choice) => choice.id === e.target.value,
                        );
                        if (selected)
                          update({
                            target: selected.id,
                            title: selected.title,
                            revision: selected.id === item.target ? item.revision : undefined,
                          });
                      }}
                    >
                      <option value="">Select an item</option>
                      {item.target &&
                        !choices.some(
                          (choice) => choice.id === item.target,
                        ) && (
                          <option value={item.target}>
                            {item.title} (unavailable)
                          </option>
                        )}
                      {choices.map((choice) => (
                        <option key={choice.id} value={choice.id}>
                          {choice.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    HTTPS link{" "}
                    <input
                      type="url"
                      required
                      value={item.target}
                      onChange={(e) =>
                        update({ target: e.target.value.trim() })
                      }
                    />
                  </label>
                )}
                <label>
                  Display title{" "}
                  <input
                    required
                    value={item.title}
                    onChange={(e) => update({ title: e.target.value })}
                  />
                </label>
                <label>
                  Assigned pages or instructions{" "}
                  <input
                    value={item.scope}
                    onChange={(e) => update({ scope: e.target.value })}
                  />
                </label>
                {item.kind === "source" && (
                  <label>
                    Start on PDF page{" "}
                    <input
                      type="number"
                      min={1}
                      value={item.page ?? ""}
                      onChange={(e) =>
                        update({
                          page: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        })
                      }
                    />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setEditing({
                      ...editing,
                      items: editing.items.filter((_, at) => at !== index),
                    })
                  }
                >
                  Remove item
                </button>
              </fieldset>
            );
          })}
          <div className="row wrap">
            <label>
              Item type
              <select
                value={newKind}
                onChange={(e) =>
                  setNewKind(e.target.value as ReadingItem["kind"])
                }
              >
                <option value="source">Saved source</option>
                <option value="note">Saved note</option>
                <option value="link">Reading link</option>
                <option value="aid">Study aid link</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() =>
                setEditing({
                  ...editing,
                  items: [
                    ...editing.items,
                    { kind: newKind, title: "", target: "", scope: "" },
                  ],
                })
              }
            >
              Add item
            </button>
          </div>
          <div className="row wrap">
            <button className="primary" type="submit">
              Save reading group
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(undefined);
                setMessage("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      <p role="status">{message}</p>
      {readingSections(days, today).map(
        ([section, groups]) =>
          (section === "Today" || groups.length > 0) && (
            <section key={section} aria-label={section}>
              <h3>{section}</h3>
              {!groups.length && (
                <p className="muted">No readings scheduled today.</p>
              )}
              {groups.map((day) => {
                const readings = day.items.filter((item) => !isStudyAid(item));
                const aids = day.items.filter(isStudyAid);
                const date = day.date
                  ? new Intl.DateTimeFormat(undefined, {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    }).format(new Date(day.date))
                  : "No class date";
                return (
                  <article className="panel reading-day" key={day.id}>
                    <div className="row between wrap">
                      <div>
                        <p className="muted">{date}</p>
                        <h4>{day.topic}</h4>
                      </div>
                      <button
                        onClick={() => edit(day)}
                        aria-label={`Edit ${day.topic}`}
                      >
                        Edit
                      </button>
                    </div>
                    {readings.length > 0 && (
                      <>
                        <p>
                          {readings.length} required{" "}
                          {readings.length === 1 ? "reading" : "readings"}
                        </p>
                        <ul>
                          {day.items.map(
                            (item, index) =>
                              !isStudyAid(item) && renderItem(day, item, index),
                          )}
                        </ul>
                      </>
                    )}
                    {aids.length > 0 && (
                      <>
                        <h5>Study aids</h5>
                        <ul>{aids.map((item) => renderItem(day, item, -1))}</ul>
                      </>
                    )}
                  </article>
                );
              })}
            </section>
          ),
      )}
      <details>
        <summary>Import schedule rows</summary>
        <form onSubmit={importRows}>
          <p>
            Paste tab-separated rows with date (YYYY-MM-DD or blank), topic,
            kind (source, note, link, aid), display title, exact saved title or
            HTTPS URL, assigned pages, and optional PDF start page.
          </p>
          <label>
            Schedule rows{" "}
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
          </label>
          <button type="submit">Import rows</button>
        </form>
      </details>
    </div>
  );
}
