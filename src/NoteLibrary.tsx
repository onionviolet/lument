import type { Course, Note } from "./model";
import { belongsToCourse, noteSummary } from "./course-workspace";
import { date } from "./ui";
import type React from "react";
import {
  GroupSection,
  SelectionBar,
  useSelection,
  dateGroup,
  dateGroupOrder,
  useContextMenu,
  useDragToMove,
  useListPrefs,
  type MenuItem,
} from "./organize";

// Actions that take a list apply to every selected note at once.
export type NoteActions = {
  open: (n: Note) => void;
  addToCourse: (notes: Note[], c: Course) => void;
  removeFromCourse: (notes: Note[], c: Course) => void;
  remove: (notes: Note[]) => void;
  drop: (notes: Note[], target: string) => void;
};

type Group = { key: string; title: string; notes: Note[]; drop?: string };

// A note's course membership is a [Course: …](#course=id) link in its body, so a
// note can sit in several courses. Membership through a linked source cannot be
// removed from the note itself.
export const explicitlyInCourse = (n: Note, c: Course) =>
  n.body.includes(`](#course=${encodeURIComponent(c.id)})`);

export function groupNotes(notes: Note[], courses: Course[], groupBy: string, now = Date.now()): Group[] {
  if (groupBy === "none") return [{ key: "all", title: "All notes", notes }];
  if (groupBy === "date")
    return dateGroupOrder
      .map((title) => ({ key: "date:" + title, title, notes: notes.filter((n) => dateGroup(n.updated, now) === title) }))
      .filter((g) => g.notes.length);
  if (groupBy === "type")
    return [
      { key: "type:learner", title: "Your notes", notes: notes.filter((n) => n.authorship === "learner") },
      { key: "type:draft", title: "AI drafts to review", notes: notes.filter((n) => n.authorship === "AI draft" && !n.reviewed) },
      { key: "type:reviewed", title: "Reviewed AI notes", notes: notes.filter((n) => n.authorship === "AI draft" && n.reviewed) },
    ].filter((g) => g.notes.length);
  // By course: a note in several courses appears in each; Inbox holds the rest.
  const groups: Group[] = courses.map((c) => ({
    key: "course:" + c.id,
    title: c.title,
    drop: "course:" + c.id,
    notes: notes.filter((n) => belongsToCourse(n, c)),
  }));
  groups.push({ key: "inbox", title: "Inbox · no course", notes: notes.filter((n) => !courses.some((c) => belongsToCourse(n, c))) });
  return groups.filter((g) => g.notes.length);
}

export function NoteLibrary({
  notes,
  courses,
  grouped,
  enabled,
  actions,
}: {
  notes: Note[];
  courses: Course[];
  // False inside one course, where grouping by course has one section.
  grouped: boolean;
  enabled: boolean;
  actions: NoteActions;
}) {
  const { prefs, change, toggleGroup } = useListPrefs("notes", { groupBy: "course", density: "rows", collapsed: [] });
  const menu = useContextMenu();
  const groupBy = !grouped && prefs.groupBy === "course" ? "none" : prefs.groupBy;
  const groups = groupNotes(notes, courses, groupBy);
  const selection = useSelection([...new Set(groups.flatMap((g) => g.notes.map((n) => n.id)))]);
  const byId = (ids: string[]) => notes.filter((n) => ids.includes(n.id));
  const drag = useDragToMove("note", enabled, (id, target) => {
    const ids = selection.targets(id);
    actions.drop(byId(ids), target);
    if (ids.length > 1) selection.clear();
  });
  const showHeadings = groupBy !== "none" && groups.length > 0;
  const coursesOf = (n: Note) => courses.filter((c) => belongsToCourse(n, c));

  const courseItems = (chosen: Note[]): MenuItem[] => {
    const all = (c: Course) => chosen.every((n) => belongsToCourse(n, c));
    const some = (c: Course) => chosen.some((n) => belongsToCourse(n, c));
    const removable = (c: Course) => chosen.some((n) => explicitlyInCourse(n, c));
    const linked = courses.filter(some);
    return [
      { heading: "Add to course" },
      ...courses.filter((c) => !all(c)).map((c) => ({ label: c.title, action: () => actions.addToCourse(chosen, c) })),
      ...(linked.length ? [{ heading: "Remove from course" } as MenuItem] : []),
      ...linked.map((c) => ({
        label: c.title,
        disabled: !removable(c),
        hint: removable(c) ? undefined : "Linked through its source; remove it in the course",
        action: () => actions.removeFromCourse(chosen, c),
      })),
    ];
  };
  const items = (n: Note): MenuItem[] => {
    const ids = selection.targets(n.id);
    if (ids.length > 1)
      return [
        { heading: `${ids.length} selected notes` },
        ...courseItems(byId(ids)),
        { heading: "Manage" },
        { label: "Clear selection", action: selection.clear },
        { label: `Delete ${ids.length} notes…`, danger: true, action: () => actions.remove(byId(ids)) },
      ];
    return [
      { label: "Open", action: () => actions.open(n) },
      { label: selection.has(n.id) ? "Deselect" : "Select", hint: "Cmd click also selects", action: () => selection.toggle(n.id) },
      ...courseItems([n]),
      { heading: "Manage" },
      { label: "Delete note…", danger: true, action: () => actions.remove([n]) },
    ];
  };
  const label = (n: Note) => {
    const count = selection.targets(n.id).length;
    return count > 1 ? `${count} notes` : n.title;
  };
  const openOrSelect = (event: React.MouseEvent, n: Note) => {
    if (!selection.click(event, n.id)) actions.open(n);
  };

  const card = (n: Note, key: string) => {
    const where = coursesOf(n).map((c) => c.title).join(" · ") || "Inbox";
    return prefs.density === "rows" ? (
      <div className="note-row" key={key} data-note-id={n.id} data-selected={selection.has(n.id) || undefined} {...drag.handlers(n.id, label(n))}>
        <button className="note-title-button" data-drag-handle
          aria-pressed={selection.ids.length ? selection.has(n.id) : undefined}
          onClick={(event) => openOrSelect(event, n)} {...menu.keys(n.title, () => items(n))}>
          <span className="note-row-title">{n.title}</span>
          <span className="muted small">
            {groupBy === "course" ? "" : where + " · "}
            {date(n.updated)}
          </span>
        </button>
        {n.authorship === "AI draft" && <span className="badge">{n.reviewed ? "AI · reviewed" : "AI draft"}</span>}
        {menu.trigger(n.title, () => items(n))}
      </div>
    ) : (
      <article className="panel note-card" key={key} data-note-id={n.id} data-selected={selection.has(n.id) || undefined} {...drag.handlers(n.id, label(n))}>
        <div className="row between">
          <span className="badge">{n.authorship}</span>
          {menu.trigger(n.title, () => items(n))}
        </div>
        <button className="note-title-button" data-drag-handle
          aria-pressed={selection.ids.length ? selection.has(n.id) : undefined}
          onClick={(event) => openOrSelect(event, n)} {...menu.keys(n.title, () => items(n))}>
          <h3>{n.title}</h3>
          <p>{noteSummary(n)}</p>
          <span className="muted small">
            {where} · {date(n.updated)}
          </span>
        </button>
      </article>
    );
  };
  const list = (group: Group) => (
    <div className={prefs.density === "rows" ? "note-rows" : "source-grid"}>
      {group.notes.map((n) => card(n, `${group.key}:${n.id}`))}
    </div>
  );

  return (
    <>
      <div className="row wrap library-view-controls">
        <label>
          Group by
          <select value={prefs.groupBy} onChange={(event) => change({ groupBy: event.target.value })}>
            {grouped && <option value="course">Course</option>}
            <option value="type">Type</option>
            <option value="date">Last edited</option>
            <option value="none">No groups</option>
          </select>
        </label>
        <div className="row segmented" role="group" aria-label="Layout">
          <button aria-pressed={prefs.density === "rows"} onClick={() => change({ density: "rows" })}>
            Rows
          </button>
          <button aria-pressed={prefs.density === "cards"} onClick={() => change({ density: "cards" })}>
            Cards
          </button>
        </div>
        <span className="muted small">Drag a note onto a course to add it there, or right-click it for more. Cmd or Shift click selects several.</span>
      </div>
      <SelectionBar count={selection.ids.length} noun="notes" clear={selection.clear}>
        <button type="button" aria-haspopup="menu" onClick={(event) => menu.show(event, "selected notes", courseItems(byId(selection.ids)))}>
          Course…
        </button>
        <button type="button" className="danger" onClick={() => actions.remove(byId(selection.ids))}>
          Delete…
        </button>
      </SelectionBar>
      {showHeadings
        ? groups.map((group) => (
            <GroupSection
              key={group.key}
              id={group.key}
              title={group.title}
              count={group.notes.length}
              collapsed={prefs.collapsed.includes(group.key)}
              toggle={() => toggleGroup(group.key)}
              drop={group.drop ? { target: group.drop, accepts: "note" } : undefined}
            >
              {list(group)}
            </GroupSection>
          ))
        : groups.map((group) => <div key={group.key}>{list(group)}</div>)}
      {menu.element}
      {drag.preview}
    </>
  );
}
