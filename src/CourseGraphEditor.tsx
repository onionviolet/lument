import type { Refusable } from "./useWorkspace";
import { useState } from "react";
import { id, type Course, type Note, type Workspace } from "./model";
import {
  readCourseGraph,
  repairCourseGraph,
  saveCourseGraph,
  type CourseGraph,
} from "./course-graph";

export function CourseGraphEditor({
  w,
  course,
  change,
  artifact,
  read,
  note,
}: {
  w: Workspace;
  course: Course;
  change: (w: Workspace) => Refusable;
  artifact: (id: string) => void;
  read: (id: string, revision?: string) => void;
  note: (note: Note) => void;
}) {
  const [message, setMessage] = useState("");
  const [unitTitle, setUnitTitle] = useState("");
  const [objectiveTitle, setObjectiveTitle] = useState("");
  const [noteId, setNoteId] = useState("");
  const [sourceId, setSourceId] = useState("");
  let state: ReturnType<typeof readCourseGraph>;
  try {
    state = readCourseGraph(w, course);
  } catch (e) {
    let repairable = false;
    try {
      repairCourseGraph(w, course);
      repairable = true;
    } catch {
      /* Structural errors cannot be repaired by removing resource links. */
    }
    return (
      <section className="panel">
        <h2>Course structure</h2>
        <p role="alert">{(e as Error).message}</p>
        <p>The original structure note is preserved in Sources & notes.</p>
        {repairable && (
          <button
            onClick={() => {
              try {
                change(
                  saveCourseGraph(w, course, repairCourseGraph(w, course)),
                );
                setMessage(
                  "Structure updated. Check the shared save indicator for persistence.",
                );
              } catch (error) {
                setMessage((error as Error).message);
              }
            }}
          >
            Remove missing resource links and keep their history
          </button>
        )}
        {message && <p role="status">{message}</p>}
      </section>
    );
  }
  const graph = state.graph;
  const objectives = [...course.objectives, ...(graph.objectives || [])];
  function edit(transform: (g: CourseGraph) => void) {
    const next = structuredClone(graph);
    transform(next);
    try {
      change(
        saveCourseGraph(
          w,
          course,
          next,
          state.document?.revisions.at(-1)?.id || "legacy",
        ),
      );
      setMessage(
        "Course structure updated. Check the shared save indicator for persistence.",
      );
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  return (
    <section className="panel" aria-label="Course structure">
      <h2>Course structure</h2>
      <p className="muted">
        Arrange existing objectives into units. Prerequisites describe order,
        not mastery, and do not lock practice. Artifact links reuse the saved
        original.
      </p>
      <p className="small">
        {state.document
          ? `${state.document.revisions.length} structure revisions`
          : "Existing objectives are shown in one unit. Editing saves the first structure revision."}
      </p>
      {message && <p role="status">{message}</p>}
      {state.document && state.document.revisions.length > 1 && (
        <details>
          <summary>Earlier structure revisions</summary>
          {state.document.revisions.slice(0, -1).map((revision, index) => (
            <p key={revision.id}>
              Revision {index + 1},{" "}
              {new Date(revision.created).toLocaleString()}{" "}
              <button
                onClick={() =>
                  edit((g) => {
                    for (const key of Object.keys(g))
                      delete (g as unknown as Record<string, unknown>)[key];
                    Object.assign(g, structuredClone(revision.graph));
                  })
                }
              >
                Restore structure revision {index + 1}
              </button>
            </p>
          ))}
        </details>
      )}
      {graph.units.map((unit, index) => (
        <section className="panel" key={unit.id}>
          <div className="row wrap">
            <label>
              Unit title
              <input
                aria-label={`Unit ${index + 1} title`}
                defaultValue={unit.title}
                key={`${unit.id}-${unit.title}`}
                onBlur={(e) => {
                  if (e.target.value !== unit.title)
                    edit((g) => {
                      g.units[index].title = e.target.value.trim();
                    });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
            </label>
            <button
              disabled={index === 0}
              aria-label={`Move ${unit.title} up`}
              onClick={() =>
                edit((g) => {
                  [g.units[index - 1], g.units[index]] = [
                    g.units[index],
                    g.units[index - 1],
                  ];
                })
              }
            >
              Move unit up
            </button>
            <button
              disabled={index === graph.units.length - 1}
              aria-label={`Move ${unit.title} down`}
              onClick={() =>
                edit((g) => {
                  [g.units[index], g.units[index + 1]] = [
                    g.units[index + 1],
                    g.units[index],
                  ];
                })
              }
            >
              Move unit down
            </button>
            <button
              disabled={graph.units.length === 1 || !!unit.objectiveIds.length}
              onClick={() =>
                edit((g) => {
                  g.units.splice(index, 1);
                })
              }
            >
              Remove empty unit
            </button>
          </div>
          {!unit.objectiveIds.length && (
            <p className="muted">
              Move an objective here using its Unit selector.
            </p>
          )}
          {unit.objectiveIds.map((objectiveId, position) => {
            const objective = objectives.find((o) => o.id === objectiveId)!;
            const links = graph.artifacts[objectiveId] || [];
            return (
              <article className="panel" key={objectiveId}>
                <h3>{objective.title}</h3>
                {!course.objectives.some((o) => o.id === objectiveId) && (
                  <label>
                    Objective title
                    <input
                      defaultValue={objective.title}
                      key={`${objectiveId}-${objective.title}`}
                      onBlur={(e) => {
                        if (e.target.value !== objective.title)
                          edit((g) => {
                            g.objectives!.find(
                              (o) => o.id === objectiveId,
                            )!.title = e.target.value.trim();
                          });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                    />
                  </label>
                )}
                {"noteId" in objective && objective.noteId && (
                  <button
                    onClick={() =>
                      note(w.notes.find((n) => n.id === objective.noteId)!)
                    }
                  >
                    Open note:{" "}
                    {w.notes.find((n) => n.id === objective.noteId)?.title}
                  </button>
                )}
                {objective.sourceId && (
                  <button
                    onClick={() =>
                      read(
                        objective.sourceId!,
                        "sourceRevision" in objective
                          ? objective.sourceRevision
                          : undefined,
                      )
                    }
                  >
                    Open source:{" "}
                    {w.sources.find((s) => s.id === objective.sourceId)?.title}
                  </button>
                )}
                {"sourceRevision" in objective && objective.sourceId && objective.sourceRevision &&
                  w.sources.find((s) => s.id === objective.sourceId)?.current !== objective.sourceRevision &&
                  w.sources.some((s) => s.id === objective.sourceId) && (
                    <div className="row wrap">
                      <span className="muted small">The linked source has a newer revision. Existing reviewed question links will need review again.</span>
                      <button onClick={() => edit((g) => {
                        const source = w.sources.find((s) => s.id === objective.sourceId)!;
                        g.objectives!.find((o) => o.id === objectiveId)!.sourceRevision = source.current;
                      })}>Use current source for {objective.title}</button>
                    </div>
                  )}
                {!course.objectives.some((o) => o.id === objectiveId) && (
                  <p className="muted small">
                    Planning objective. No activity or learner evidence has been
                    created.
                  </p>
                )}
                <div className="row wrap">
                  <label>
                    Unit for {objective.title}
                    <select
                      value={unit.id}
                      onChange={(e) =>
                        edit((g) => {
                          for (const u of g.units)
                            u.objectiveIds = u.objectiveIds.filter(
                              (o) => o !== objectiveId,
                            );
                          g.units
                            .find((u) => u.id === e.target.value)!
                            .objectiveIds.push(objectiveId);
                        })
                      }
                    >
                      {graph.units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    disabled={position === 0}
                    aria-label={`Move ${objective.title} up`}
                    onClick={() =>
                      edit((g) => {
                        const ids = g.units[index].objectiveIds;
                        [ids[position - 1], ids[position]] = [
                          ids[position],
                          ids[position - 1],
                        ];
                      })
                    }
                  >
                    Move objective up
                  </button>
                </div>
                <details>
                  <summary>
                    Prerequisites for {objective.title} (
                    {(graph.prerequisites[objectiveId] || []).length} selected)
                  </summary>
                  <fieldset>
                    <legend>Prerequisites for {objective.title}</legend>
                    {objectives
                      .filter((o) => o.id !== objectiveId)
                      .map((other) => (
                        <label className="row" key={other.id}>
                          <input
                            type="checkbox"
                            checked={(
                              graph.prerequisites[objectiveId] || []
                            ).includes(other.id)}
                            onChange={(e) =>
                              edit((g) => {
                                const old = g.prerequisites[objectiveId] || [];
                                g.prerequisites[objectiveId] = e.target.checked
                                  ? [...old, other.id]
                                  : old.filter((p) => p !== other.id);
                              })
                            }
                          />
                          {other.title}
                        </label>
                      ))}
                    {objectives.length < 2 && (
                      <p className="muted">
                        Add another objective to this course to define
                        prerequisites.
                      </p>
                    )}
                  </fieldset>
                </details>
                <label>
                  Link saved artifact to {objective.title}
                  <select
                    value=""
                    onChange={(e) => {
                      const value = e.target.value;
                      if (value)
                        edit((g) => {
                          g.artifacts[objectiveId] = [...links, value];
                        });
                    }}
                  >
                    <option value="">Choose artifact</option>
                    {(w.artifacts || [])
                      .filter((a) => !links.includes(a.id))
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title} ({a.status})
                        </option>
                      ))}
                  </select>
                </label>
                {links.map((link) => (
                  <div className="row wrap" key={link}>
                    <button onClick={() => artifact(link)}>
                      Open {w.artifacts!.find((a) => a.id === link)!.title}
                    </button>
                    <button
                      onClick={() =>
                        edit((g) => {
                          g.artifacts[objectiveId] = links.filter(
                            (a) => a !== link,
                          );
                        })
                      }
                    >
                      Unlink artifact
                    </button>
                  </div>
                ))}
              </article>
            );
          })}
        </section>
      ))}
      <details>
        <summary>Add a planning objective</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!objectiveTitle.trim()) return;
            const objectiveId = id();
            edit((g) => {
              const source = w.sources.find((s) => s.id === sourceId);
              g.objectives = [
                ...(g.objectives || []),
                {
                  id: objectiveId,
                  title: objectiveTitle.trim(),
                  ...(noteId ? { noteId } : {}),
                  ...(source
                    ? { sourceId: source.id, sourceRevision: source.current }
                    : {}),
                },
              ];
              g.units[0].objectiveIds.push(objectiveId);
            });
            setObjectiveTitle("");
          }}
        >
          <label>
            Objective title
            <input
              value={objectiveTitle}
              onChange={(e) => setObjectiveTitle(e.target.value)}
            />
          </label>
          <label>
            Objective note (optional)
            <select value={noteId} onChange={(e) => setNoteId(e.target.value)}>
              <option value="">No note</option>
              {w.notes
                .filter((n) => n.id !== state.note?.id)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Objective source (optional)
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
            >
              <option value="">No source</option>
              {w.sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <button disabled={!objectiveTitle.trim()}>Add objective</button>
        </form>
      </details>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          if (!unitTitle.trim()) return;
          edit((g) => {
            g.units.push({
              id: id(),
              title: unitTitle.trim(),
              objectiveIds: [],
            });
          });
          setUnitTitle("");
        }}
      >
        <label>
          New unit title
          <input
            value={unitTitle}
            onChange={(e) => setUnitTitle(e.target.value)}
          />
        </label>
        <button disabled={!unitTitle.trim()}>Add unit</button>
      </form>
    </section>
  );
}
