import { studyableCard } from "./engine";
import { readSetMode } from "./study-mode";
import type React from "react";
import { ArrowRight, Star } from "lucide-react";
import type { Folder, SetData } from "./model";
import { date } from "./ui-core";
import {
  GroupSection,
  SelectionBar,
  dateGroup,
  dateGroupOrder,
  dropTarget,
  useContextMenu,
  useDragToMove,
  useListPrefs,
  useSelection,
  type MenuItem,
} from "./organize";

// Actions that take a list apply to every selected set at once.
export type SetActions = {
  open: (s: SetData) => void;
  study: (s: SetData) => void;
  edit: (s: SetData) => void;
  duplicate: (s: SetData) => void;
  favorite: (ids: string[], value: boolean) => void;
  archive: (ids: string[], value: boolean) => void;
  remove: (ids: string[]) => void;
  move: (ids: string[], folderId: string | undefined) => void;
  newFolder: (ids: string[]) => void;
  // A folder, "unfiled", "favorite" or "archived".
  drop: (ids: string[], target: string) => void;
  // Place the sets before or after another set in your own order.
  reorder: (ids: string[], targetId: string, side: "before" | "after") => void;
};

// Your own order: sets with a position first, then the rest newest first.
export const manualOrder = (a: SetData, b: SetData) =>
  (a.order ?? Infinity) - (b.order ?? Infinity) || b.updated - a.updated;

// Your own order is one ranking across all sets. Placing sets next to another also
// puts them in that set's folder. Only sets whose position or folder changes are new
// objects, so storage rewrites just those.
export function placeSets(sets: SetData[], ids: string[], targetId: string, side: "before" | "after"): SetData[] {
  const target = sets.find((x) => x.id === targetId);
  if (!target || ids.includes(targetId)) return sets;
  const ranked = [...sets].sort(manualOrder);
  const moving = ranked.filter((x) => ids.includes(x.id));
  const rest = ranked.filter((x) => !ids.includes(x.id));
  rest.splice(rest.indexOf(target) + (side === "after" ? 1 : 0), 0, ...moving);
  const rank = new Map(rest.map((x, i) => [x.id, i]));
  return sets.map((x) => {
    const order = rank.get(x.id)!;
    const folderId = ids.includes(x.id) ? target.folderId : x.folderId;
    return x.order === order && x.folderId === folderId ? x : { ...x, order, folderId };
  });
}

type Group = { key: string; title: string; sets: SetData[]; drop?: string };

// Sections for the current list. Grouping by folder keeps folder order, then sets
// outside any folder, then the sample sets, which are usually the least relevant.
export function groupSets(sets: SetData[], folders: Folder[], groupBy: string, now = Date.now()): Group[] {
  if (groupBy === "none") return [{ key: "all", title: "All sets", sets }];
  if (groupBy === "date")
    return dateGroupOrder
      .map((title) => ({ key: "date:" + title, title, sets: sets.filter((s) => dateGroup(s.updated, now) === title) }))
      .filter((g) => g.sets.length);
  const live = folders.filter((f) => !f.archived);
  const inLiveFolder = (s: SetData) => live.some((f) => f.id === s.folderId);
  const groups: Group[] = live.map((f) => ({
    key: "folder:" + f.id,
    title: f.title,
    drop: "folder:" + f.id,
    sets: sets.filter((s) => s.folderId === f.id),
  }));
  groups.push({ key: "unfiled", title: "Not in a folder", drop: "unfiled", sets: sets.filter((s) => !s.demo && !inLiveFolder(s)) });
  groups.push({ key: "samples", title: "Samples", sets: sets.filter((s) => s.demo && !inLiveFolder(s)) });
  return groups.filter((g) => g.sets.length);
}

export function SetLibrary({
  sets,
  folders,
  grouped,
  enabled,
  manual,
  actions,
}: {
  sets: SetData[];
  folders: Folder[];
  // False inside one folder, where a single section adds nothing.
  grouped: boolean;
  enabled: boolean;
  // Sorted by your own order, so sets can be dragged into place.
  manual: boolean;
  actions: SetActions;
}) {
  const { prefs, change, toggleGroup } = useListPrefs("sets", { groupBy: "folder", density: "cards", collapsed: [] });
  const menu = useContextMenu();
  const groups = grouped ? groupSets(sets, folders, prefs.groupBy) : [{ key: "all", title: "", sets }];
  const showHeadings = grouped && prefs.groupBy !== "none" && groups.length > 0;
  const order = [...new Set(groups.flatMap((g) => g.sets.map((s) => s.id)))];
  const selection = useSelection(order);
  const drag = useDragToMove("set", enabled, (id, target) => {
    const ids = selection.targets(id);
    const side = target.match(/^set:(.+):(before|after)$/);
    if (side) {
      if (!ids.includes(side[1])) actions.reorder(ids, side[1], side[2] as "before" | "after");
    } else actions.drop(ids, target);
    if (ids.length > 1) selection.clear();
  });
  const byId = (ids: string[]) => sets.filter((s) => ids.includes(s.id));
  const neighbors = (s: SetData) => {
    const list = groups.find((g) => g.sets.includes(s))?.sets ?? [];
    const i = list.indexOf(s);
    return { prev: list[i - 1], next: list[i + 1] };
  };

  const moveItems = (ids: string[], current?: string): MenuItem[] => [
    { heading: "Move to folder" },
    ...folders
      .filter((f) => !f.archived)
      .map((f) => ({
        label: f.title,
        disabled: current === f.id,
        hint: current === f.id ? "Already here" : undefined,
        action: () => actions.move(ids, f.id),
      })),
    { label: "No folder", disabled: ids.length === 1 && !current, action: () => actions.move(ids, undefined) },
    { label: "New folder…", action: () => actions.newFolder(ids) },
  ];
  const items = (s: SetData): MenuItem[] => {
    const ids = selection.targets(s.id);
    if (ids.length > 1) {
      const chosen = byId(ids);
      const allFavorite = chosen.every((x) => x.favorite);
      const allArchived = chosen.every((x) => x.archived);
      return [
        { heading: `${ids.length} selected sets` },
        { label: allFavorite ? "Remove from favorites" : "Add to favorites", action: () => actions.favorite(ids, !allFavorite) },
        ...moveItems(ids),
        { heading: "Manage" },
        { label: allArchived ? "Unarchive" : "Archive", action: () => actions.archive(ids, !allArchived) },
        { label: "Clear selection", action: selection.clear },
        { label: `Delete ${ids.length} sets…`, danger: true, action: () => actions.remove(ids) },
      ];
    }
    const { prev, next } = neighbors(s);
    return [
      { label: "Open", action: () => actions.open(s) },
      { label: s.cards.some(studyableCard) ? "Study · " + readSetMode(s.id) : "Finish set", action: () => actions.study(s) },
      { label: "Edit cards", action: () => actions.edit(s) },
      { label: s.favorite ? "Remove from favorites" : "Add to favorites", action: () => actions.favorite([s.id], !s.favorite) },
      { label: "Duplicate", action: () => actions.duplicate(s) },
      { label: selection.has(s.id) ? "Deselect" : "Select", hint: "Cmd click also selects", action: () => selection.toggle(s.id) },
      ...(manual
        ? [
            { heading: "Your order" } as MenuItem,
            { label: "Move earlier", disabled: !prev, action: () => prev && actions.reorder([s.id], prev.id, "before") },
            { label: "Move later", disabled: !next, action: () => next && actions.reorder([s.id], next.id, "after") },
          ]
        : []),
      ...moveItems([s.id], s.folderId),
      { heading: "Manage" },
      { label: s.archived ? "Unarchive" : "Archive", action: () => actions.archive([s.id], !s.archived) },
      { label: "Delete set…", danger: true, action: () => actions.remove([s.id]) },
    ];
  };

  const folderName = (s: SetData) => folders.find((f) => f.id === s.folderId)?.title;
  const label = (s: SetData) => {
    const n = selection.targets(s.id).length;
    return n > 1 ? `${n} sets` : s.title;
  };
  const openOrSelect = (event: React.MouseEvent, s: SetData) => {
    if (!selection.click(event, s.id)) actions.open(s);
  };
  const tile = (s: SetData, key: string) => (
    <article
      className={prefs.density === "rows" ? "set-row" : "set-tile"}
      key={key}
      data-set-id={s.id}
      data-selected={selection.has(s.id) || undefined}
      {...(manual && enabled ? dropTarget("set:" + s.id, "set", prefs.density === "rows" ? "y" : "x") : {})}
      {...drag.handlers(s.id, label(s))}
    >
      {prefs.density === "rows" ? (
        <>
          <button
            className="set-title-button"
            data-drag-handle
            aria-pressed={selection.ids.length ? selection.has(s.id) : undefined}
            onClick={(event) => openOrSelect(event, s)}
            {...menu.keys(s.title, () => items(s))}
          >
            <span className="set-row-title">{s.title}</span>
            <span className="muted small">
              {s.cards.length} cards
              {folderName(s) && !showHeadings ? ` · ${folderName(s)}` : ""}
              {" · "}
              {s.demo ? "Original demo" : "Edited " + date(s.updated)}
            </span>
          </button>
          <button
            className="quiet icon"
            aria-label={`Favorite ${s.title}`}
            aria-pressed={s.favorite}
            onClick={() => actions.favorite([s.id], !s.favorite)}
          >
            <Star size={16} fill={s.favorite ? "currentColor" : "none"} />
          </button>
          <button className="quiet" onClick={() => actions.study(s)}>
            {s.cards.some(studyableCard) ? "Study · " + readSetMode(s.id) : "Finish set"} <ArrowRight size={16} />
          </button>
          {menu.trigger(s.title, () => items(s))}
        </>
      ) : (
        <>
          <div className="row between">
            <span className="badge">{s.cards.length} cards</span>
            <span className="row tile-actions">
              <button
                className="quiet icon"
                aria-label={`Favorite ${s.title}`}
                aria-pressed={s.favorite}
                onClick={() => actions.favorite([s.id], !s.favorite)}
              >
                <Star size={17} fill={s.favorite ? "currentColor" : "none"} />
              </button>
              {menu.trigger(s.title, () => items(s))}
            </span>
          </div>
          <button
            className="set-title-button"
            data-drag-handle
            aria-pressed={selection.ids.length ? selection.has(s.id) : undefined}
            onClick={(event) => openOrSelect(event, s)}
            {...menu.keys(s.title, () => items(s))}
          >
            <h3>{s.title}</h3>
            {s.description && <p>{s.description}</p>}
          </button>
          <div className="row between tile-footer">
            <span className="muted small">
              {s.demo ? "Original demo" : "Edited " + date(s.updated)}
              {folderName(s) && !showHeadings ? ` · ${folderName(s)}` : ""}
            </span>
            <button className="quiet" onClick={() => actions.study(s)}>
              {s.cards.some(studyableCard) ? "Study · " + readSetMode(s.id) : "Finish set"} <ArrowRight size={16} />
            </button>
          </div>
        </>
      )}
    </article>
  );
  const list = (group: Group) => (
    <div className={prefs.density === "rows" ? "set-rows" : "set-grid"}>
      {group.sets.map((s) => tile(s, `${group.key}:${s.id}`))}
    </div>
  );
  const chosen = byId(selection.ids);

  return (
    <>
      <div className="row wrap library-view-controls">
        {grouped && (
          <label>
            Group by
            <select value={prefs.groupBy} onChange={(event) => change({ groupBy: event.target.value })}>
              <option value="folder">Folder</option>
              <option value="date">Last edited</option>
              <option value="none">No groups</option>
            </select>
          </label>
        )}
        <div className="row segmented" role="group" aria-label="Layout">
          <button aria-pressed={prefs.density === "cards"} onClick={() => change({ density: "cards" })}>
            Cards
          </button>
          <button aria-pressed={prefs.density === "rows"} onClick={() => change({ density: "rows" })}>
            Rows
          </button>
        </div>
        <span className="muted small">
          {manual ? "Drag a set onto another to reorder, or onto a folder to move it." : "Drag a set onto a folder, or right-click it for more."} Cmd or
          Shift click selects several.
        </span>
      </div>
      <SelectionBar count={selection.ids.length} noun="sets" clear={selection.clear}>
        <button
          type="button"
          onClick={() => {
            const all = chosen.every((x) => x.favorite);
            actions.favorite(selection.ids, !all);
          }}
        >
          {chosen.every((x) => x.favorite) ? "Unfavorite" : "Favorite"}
        </button>
        <button type="button" aria-haspopup="menu" onClick={(event) => menu.show(event, "selected sets", moveItems(selection.ids))}>
          Move to folder…
        </button>
        <button
          type="button"
          onClick={() => {
            const all = chosen.every((x) => x.archived);
            actions.archive(selection.ids, !all);
            selection.clear();
          }}
        >
          {chosen.every((x) => x.archived) ? "Unarchive" : "Archive"}
        </button>
        <button type="button" className="danger" onClick={() => actions.remove(selection.ids)}>
          Delete…
        </button>
      </SelectionBar>
      {showHeadings
        ? groups.map((group) => (
            <GroupSection
              key={group.key}
              id={group.key}
              title={group.title}
              count={group.sets.length}
              collapsed={prefs.collapsed.includes(group.key)}
              toggle={() => toggleGroup(group.key)}
              drop={group.drop ? { target: group.drop, accepts: "set" } : undefined}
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
