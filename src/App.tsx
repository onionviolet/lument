import Assessments from "./Assessments";
import { activeTest, type QuestionSource } from "./assessment";
import AIWorkspace from "./AIWorkspace";
import { version as appVersion } from "../package.json";
import { type Page } from "./model";
import Dashboard from "./Dashboard";
import ActivityPage from "./ActivityPage";
import SettingsPage from "./SettingsPage";
import SetPage from "./SetPage";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Home,
  Layers,
  BookOpen,
  FileText,
  Settings,
  Search,
  Plus,
  Folder as FolderIcon,
  Star,
  ArrowRight,
  ChevronRight,
  Sun,
  Moon,
  Check,
  Copy,
  Trash2,
  Archive,
  Download,
  Upload,
  Menu,
  RefreshCw,
} from "lucide-react";
import {
  type Workspace,
  type SetData,
  type Session,
  type Mode,
  type Note,
  type ContextItem,
  newSet,
  newCard,
  id,
  blank,
  defaults,
} from "./model";
import { load, save, backup, download, validate, merge } from "./storage";
import { demo } from "./demo";
import { createSession, lockedSetTest, withSession } from "./engine";
import Editor from "./Editor";
import Study from "./Study";
import { StudySetup, modes } from "./StudySetup";
import { Sources } from "./Library";
import { Courses } from "./Courses";
import { Rich, Modal, Empty, date } from "./ui";
export default function App() {
  const [w, sw] = useState<Workspace | null>(null),
    [page, sp] = useState<Page>("home"),
    [selected, ss] = useState(""),
    [sourceId, sSource] = useState<string | undefined>(),
    [courseId, sCourse] = useState<string | undefined>(),
    [mode, sm] = useState<Mode>("Flashcards"),
    [sessionId, sSession] = useState(""),
    [query, sq] = useState(""),
    [sort, sSort] = useState("recent"),
    [scope, sScope] = useState("all"),
    [status, sStatus] = useState("Opening local workspace…"),
    [storageError, sStorageError] = useState(""),
    [notice, sNotice] = useState(""),
    [undo, sUndo] = useState<Workspace | null>(null),
    [menu, sMenu] = useState(false),
    [restore, sRestore] = useState<Workspace | null>(null),
    [restoreSettings, sRestoreSettings] = useState(false),
    [estimate, sEstimate] = useState(""),
    [persistent, sPersistent] = useState("Unknown");
  const [sourcePage, setSourcePage] = useState<number | undefined>();
  const [sourceRevision, setSourceRevision] = useState<string | undefined>();
  const [questionSeed, setQuestionSeed] = useState<
    QuestionSource | undefined
  >();
  const [aiSeed, setAISeed] = useState<ContextItem[]>([]);
  const [aiArtifact, setAIArtifact] = useState("");
  function assist(context: ContextItem[] = []) {
    setAISeed(context);
    setAIArtifact("");
    sq("");
    go("ai");
  }
  const skipInitialSave = useRef(true);
  const ready = useRef(false),
    pending = useRef(false),
    seq = useRef(0),
    chain = useRef(Promise.resolve()),
    latest = useRef<Workspace | null>(null);
  latest.current = w;
  useEffect(() => {
    let live = true;
    load()
      .then(async (loaded) => {
        if (!live) return;
        const state = loaded || demo();
        if (!loaded) await save(state);
        if (!live) return;
        ready.current = true;
        sw(state);
        if (activeTest(state)) sp("questions");
        sStatus("Saved on this device");
      })
      .catch((e) => {
        if (!live) return;
        sw(blank());
        ready.current = true;
        sStorageError((e as Error).message);
        sStatus("Storage unavailable");
      });
    return () => {
      live = false;
    };
  }, []);
  const persist = useCallback((state: Workspace) => {
    const n = ++seq.current;
    pending.current = true;
    sStatus("Saving…");
    chain.current = chain.current
      .catch(() => {})
      .then(() => save(state))
      .then(() => {
        if (n === seq.current && latest.current === state) {
          pending.current = false;
          sStorageError("");
          sStatus("Saved on this device");
        }
      })
      .catch((e) => {
        if (n === seq.current && latest.current === state) {
          sStorageError((e as Error).message);
          sStatus("Not saved · draft kept in this tab");
        }
      });
  }, []);
  useEffect(() => {
    if (!w || !ready.current) return;
    document.documentElement.dataset.theme = w.preferences.theme;
    if (skipInitialSave.current) {
      skipInitialSave.current = false;
      return;
    }
    const t = setTimeout(() => persist(w), 250);
    pending.current = true;
    sStatus("Saving…");
    return () => clearTimeout(t);
  }, [w, persist]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (pending.current) {
        e.preventDefault();
        e.returnValue = "Changes have not finished saving.";
      }
    };
    window.addEventListener("beforeunload", before);
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>("#workspace-search")?.focus();
      }
      if (e.key === "Escape") {
        sMenu(false);
        sq("");
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("beforeunload", before);
      window.removeEventListener("keydown", key);
    };
  }, []);
  const lastMutate = useRef(0);
  const mutate = (next: Workspace) => {
    // One snapshot per burst of edits, so Undo reverts the burst rather than one keystroke.
    const now = Date.now();
    if (w && (!undo || now - lastMutate.current > 1500)) sUndo(w);
    lastMutate.current = now;
    sw(next);
  };
  const notify = (message: string) => sNotice(message);
  const openSetTest =
    page === "study"
      ? w?.sessions.find((x) => x.id === sessionId && lockedSetTest(x))
      : undefined;
  const go = (p: Page) => {
    if (w && activeTest(w) && p !== "questions") {
      sNotice(
        "Submit the active test before opening sources, editing or tutoring.",
      );
      sp("questions");
      sMenu(false);
      return;
    }
    if (openSetTest && p !== "study") {
      sNotice("Submit the set test, or choose Leave test, before moving on.");
      sMenu(false);
      return;
    }
    sp(p);
    sMenu(false);
    sq("");
    window.scrollTo(0, 0);
  };
  function openSet(s: SetData) {
    ss(s.id);
    go("set");
  }
  function create() {
    if (!w) return;
    const s = newSet();
    mutate({ ...w, sets: [...w.sets, s] });
    ss(s.id);
    go("editor");
  }
  function openSource(source?: string, revision?: string, page?: number) {
    sSource(source);
    setSourceRevision(revision);
    setSourcePage(page);
    go("sources");
  }
  function openCourse(course?: string) {
    sCourse(course);
    go("courses");
  }
  function setup(m: Mode, setId = selected) {
    ss(setId);
    sm(m);
    go("setup");
  }
  function start(s: Session) {
    if (!w) return;
    mutate({ ...w, sessions: [...w.sessions, s] });
    sSession(s.id);
    go("study");
  }
  function abandonSetTest(s: Session) {
    // Nothing was recorded yet: test attempts exist only after submission.
    if (!w || !lockedSetTest(s)) return;
    mutate({ ...w, sessions: w.sessions.filter((x) => x.id !== s.id) });
    sSession("");
    ss(s.setIds[0] || "");
    sp(w.sets.some((x) => x.id === s.setIds[0]) ? "set" : "sets");
    sq("");
    window.scrollTo(0, 0);
  }
  function changeSession(s: Session) {
    // A recorded or corrected attempt is evidence; an earlier snapshot must not erase it.
    if (w?.sessions.find((x) => x.id === s.id)?.attempts !== s.attempts)
      sUndo(null);
    sw((current) => current && withSession(current, s));
  }
  function updateSet(s: SetData) {
    if (w) mutate({ ...w, sets: w.sets.map((x) => (x.id === s.id ? s : x)) });
  }
  function duplicate(s: SetData) {
    if (!w) return;
    const copy = {
      ...structuredClone(s),
      id: id(),
      title: s.title + " (copy)",
      cards: s.cards.map((c) => ({
        ...structuredClone(c),
        id: id(),
        revision: 1,
      })),
      updated: Date.now(),
      demo: false,
    };
    mutate({ ...w, sets: [...w.sets, copy] });
    openSet(copy);
  }
  function deleteSet(s: SetData) {
    if (
      !w ||
      !confirm(
        `Delete “${s.title}”? Its saved responses will remain in history. You can undo this change.`,
      )
    )
      return;
    mutate({ ...w, sets: w.sets.filter((x) => x.id !== s.id) });
    go("sets");
    notify("Set deleted. Undo is available in the save bar.");
  }
  async function storageStatus() {
    try {
      const e = await navigator.storage?.estimate();
      sEstimate(
        e
          ? `${((e.usage || 0) / 1048576).toFixed(1)} MB used of ${((e.quota || 0) / 1073741824).toFixed(1)} GB browser quota`
          : "Storage estimates unavailable",
      );
      sPersistent(
        navigator.storage?.persisted
          ? (await navigator.storage.persisted())
            ? "Granted"
            : "Not granted"
          : "Unavailable",
      );
    } catch {
      sEstimate("Storage status unavailable");
    }
  }
  useEffect(() => {
    if (page === "settings") storageStatus();
  }, [page]);
  // Move keyboard and screen-reader focus to the new page unless the page already placed it inside.
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    const main = document.getElementById("main-content");
    if (main && !main.contains(document.activeElement))
      main.focus({ preventScroll: true });
  }, [page]);
  if (!w)
    return (
      <div className="loading">
        <span className="brand-mark">✦</span>
        <h1>Lumen</h1>
        <p>{status}</p>
      </div>
    );
  const set = w.sets.find((s) => s.id === selected),
    session = w.sessions.find((s) => s.id === sessionId);
  const allAttempts = w.sessions.flatMap((s) => s.attempts),
    checked = allAttempts.filter((a) => a.correct !== null),
    correct = checked.filter((a) => a.correct || a.override).length;
  const known = allAttempts.filter(
    (a) => a.correct === null && a.response === "known",
  ).length;
  const activeCards = w.sets.filter((s) => !s.archived).flatMap((s) => s.cards);
  const activeRevisions = new Set(
    activeCards.map((c) => c.id + ":" + c.revision),
  );
  const reviews = w.reviews.filter((r) =>
    activeRevisions.has(r.cardId + ":" + r.revision),
  );
  const due = reviews.filter((r) => r.due <= Date.now());
  const localDay = (n: number) => new Date(n).toLocaleDateString();
  const today = allAttempts.filter(
    (a) => localDay(a.time) === localDay(Date.now()),
  );
  const unfinished = w.sessions.filter((s) => !s.done && s.questions.length);
  const sets = w.sets
    .filter(
      (s) =>
        (scope === "archived" ? s.archived : !s.archived) &&
        (scope === "favorite"
          ? s.favorite
          : scope === "all" || scope === "archived"
            ? true
            : s.folderId === scope) &&
        (!query ||
          [
            s.title,
            s.description,
            ...s.cards.map((c) => c.term + " " + c.definition + " " + c.tags),
          ]
            .join(" ")
            .toLocaleLowerCase()
            .includes(query.toLocaleLowerCase())),
    )
    .sort((a, b) =>
      sort === "title" ? a.title.localeCompare(b.title) : b.updated - a.updated,
    );
  const matches =
    query.trim() && !activeTest(w) && !openSetTest
      ? {
          sets: w.sets.filter((s) =>
            (
              s.title +
              " " +
              s.description +
              " " +
              s.cards
                .map(
                  (c) =>
                    c.term +
                    " " +
                    c.definition +
                    " " +
                    c.notes +
                    " " +
                    c.explanation +
                    " " +
                    c.tags,
                )
                .join(" ")
            )
              .toLocaleLowerCase()
              .includes(query.toLocaleLowerCase()),
          ),
          sources: w.sources.filter((s) =>
            (s.title + " " + s.revisions.find((r) => r.id === s.current)?.text)
              .toLocaleLowerCase()
              .includes(query.toLocaleLowerCase()),
          ),
          notes: w.notes.filter((n) =>
            (n.title + " " + n.body + " " + n.excerpt)
              .toLocaleLowerCase()
              .includes(query.toLocaleLowerCase()),
          ),
          artifacts: (w.artifacts || []).filter((a) =>
            (a.title + " " + a.body)
              .toLocaleLowerCase()
              .includes(query.toLocaleLowerCase()),
          ),
          courses: w.courses.filter((c) =>
            (c.title + " " + c.description)
              .toLocaleLowerCase()
              .includes(query.toLocaleLowerCase()),
          ),
        }
      : null;
  const setCard = (s: SetData) => (
    <article className="set-tile" key={s.id}>
      <div className="row between">
        <span className="badge">{s.cards.length} cards</span>
        <button
          className="quiet icon"
          aria-label={`Favorite ${s.title}`}
          aria-pressed={s.favorite}
          onClick={() => updateSet({ ...s, favorite: !s.favorite })}
        >
          <Star size={17} fill={s.favorite ? "currentColor" : "none"} />
        </button>
      </div>
      <button className="set-title-button" onClick={() => openSet(s)}>
        <h3>{s.title}</h3>
        <p>{s.description || "Your next good study session starts here."}</p>
      </button>
      <div className="row between tile-footer">
        <span className="muted small">
          {s.demo ? "Original demo" : "Edited " + date(s.updated)}
        </span>
        <button className="quiet" onClick={() => setup("Flashcards", s.id)}>
          Study <ArrowRight size={16} />
        </button>
      </div>
    </article>
  );
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to learning content
      </a>
      <aside className={"sidebar " + (menu ? "open" : "")}>
        <button className="brand" onClick={() => go("home")}>
          <span className="brand-mark">✦</span>Lumen
          <span className="brand-dot">.</span>
        </button>
        <span className="sidebar-caption">MAKE ROOM FOR LEARNING</span>
        <nav>
          {(
            [
              ["home", Home, "Overview"],
              ["sets", Layers, "Study sets"],
              ["courses", BookOpen, "Courses"],
              ["questions", Layers, "Question collections"],
              ["sources", FileText, "Sources & notes"],
              ["stats", RefreshCw, "Study activity"],
              ["ai", BookOpen, "Learning studio"],
            ] as const
          ).map(([p, Icon, label]) => (
            <button
              key={p}
              className={page === p ? "nav-active" : ""}
              onClick={() => {
                if (p === "sets") sScope("all");
                if (p === "sources") sSource(undefined);
                if (p === "courses") sCourse(undefined);
                if (p === "ai") {
                  assist();
                  return;
                }
                go(p);
              }}
            >
              <Icon size={19} />
              {label}
            </button>
          ))}
        </nav>
        <div className="row between sidebar-folders">
          <span className="sidebar-caption">FOLDERS</span>
          <button
            className="quiet icon"
            aria-label="Create folder"
            onClick={() => {
              const title = prompt("Folder name");
              if (title?.trim())
                mutate({
                  ...w,
                  folders: [...w.folders, { id: id(), title: title.trim() }],
                });
            }}
          >
            <Plus size={16} />
          </button>
        </div>
        <div className="folder-list">
          {w.folders
            .filter((f) => !f.archived)
            .map((f) => (
              <div className="row" key={f.id}>
                <button
                  className="folder-link"
                  onClick={() => {
                    sScope(f.id);
                    go("sets");
                  }}
                >
                  <FolderIcon size={16} />
                  {f.title}
                </button>
                <button
                  className="quiet icon"
                  aria-label={`Rename folder ${f.title}`}
                  onClick={() => {
                    const title = prompt("Rename folder", f.title);
                    if (title?.trim())
                      mutate({
                        ...w,
                        folders: w.folders.map((x) =>
                          x.id === f.id ? { ...x, title: title.trim() } : x,
                        ),
                      });
                  }}
                >
                  ⋯
                </button>
              </div>
            ))}
          {!w.folders.length && (
            <p className="muted small">A place for related sets.</p>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="local-badge">
            <span className="status-dot" />
            Private, on this device<p>No account. No tracking.</p>
          </div>
          <button
            className={page === "settings" ? "nav-active" : ""}
            onClick={() => go("settings")}
          >
            <Settings size={18} />
            Settings & backup
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="app-header">
          <button
            className="mobile-menu quiet"
            aria-label="Toggle navigation"
            onClick={() => sMenu(!menu)}
          >
            <Menu size={22} />
          </button>
          <div className="search">
            <Search size={19} />
            <input
              id="workspace-search"
              disabled={!!activeTest(w) || !!openSetTest}
              aria-label="Search your workspace"
              placeholder="Search your workspace"
              value={query}
              onChange={(e) => sq(e.target.value)}
            />
            <kbd>⌘ K</kbd>
          </div>
          <div className="row header-right">
            <button
              className="quiet icon"
              aria-label="Toggle theme"
              onClick={() =>
                mutate({
                  ...w,
                  preferences: {
                    ...w.preferences,
                    theme: w.preferences.theme === "light" ? "dark" : "light",
                  },
                })
              }
            >
              {w.preferences.theme === "light" ? (
                <Moon size={19} />
              ) : (
                <Sun size={19} />
              )}
            </button>
            <button className="primary" onClick={create}>
              <Plus size={17} />
              <span>Create set</span>
            </button>
            <span className="avatar" aria-label="Personal workspace">
              W
            </span>
          </div>
        </header>
        <div className={"save-bar " + (storageError ? "failed" : "")}>
          <span role="status">
            {storageError ? "⚠" : status.startsWith("Saving") ? "◌" : "✓"}{" "}
            {status}
          </span>
          {undo && !openSetTest && (
            <button
              className="quiet small"
              onClick={() => {
                sw(undo);
                sUndo(null);
              }}
            >
              Undo last change
            </button>
          )}
          {storageError && (
            <>
              <span>{storageError}</span>
              <button className="small" onClick={() => persist(w)}>
                Retry save
              </button>
              <button
                className="small"
                onClick={() =>
                  download(
                    "lumen-unsaved-draft.json",
                    JSON.stringify(backup(w), null, 2),
                  )
                }
              >
                Export draft
              </button>
            </>
          )}
        </div>
        {notice && (
          <div className="notice" role="status">
            {notice}
            <button aria-label="Dismiss message" onClick={() => sNotice("")}>
              ✕
            </button>
          </div>
        )}
        <main id="main-content" tabIndex={-1}>
          {page === "set" && set && !matches && (
            <button
              onClick={() =>
                assist([
                  {
                    kind: "card",
                    id: set.id,
                    title: set.title,
                    text: set.cards
                      .map((c) => c.term + ": " + c.definition)
                      .join("\n")
                      .slice(0, 6000),
                  },
                ])
              }
            >
              Explore this set with AI
            </button>
          )}
          {matches ? (
            <>
              <div className="page-top">
                <span className="eyebrow">SEARCH YOUR SAVED WORK</span>
                <h1>Results for “{query}”</h1>
                <button onClick={() => sq("")}>Clear search</button>
              </div>
              <div className="source-grid">
                {matches.sets.map(setCard)}
                {matches.sources.map((s) => (
                  <button
                    className="panel"
                    key={s.id}
                    onClick={() =>
                      openSource(
                        s.id,
                        s.current,
                        s.revisions
                          .find((r) => r.id === s.current)
                          ?.extraction?.pages?.find((p) =>
                            p.text
                              .toLocaleLowerCase()
                              .includes(query.trim().toLocaleLowerCase()),
                          )?.number,
                      )
                    }
                  >
                    <span className="badge">Original source</span>
                    <h3>{s.title}</h3>
                    <p>
                      {s.revisions
                        .find((r) => r.id === s.current)
                        ?.text.slice(0, 180)}
                    </p>
                  </button>
                ))}
                {matches.notes.map((n) => (
                  <button
                    className="panel"
                    key={n.id}
                    onClick={() => openSource(n.sourceId)}
                  >
                    <span className="badge">
                      {n.authorship} note ·{" "}
                      {w.sources.find((s) => s.id === n.sourceId)?.title ||
                        "Standalone"}
                    </span>
                    <h3>{n.title}</h3>
                    <p>{n.body.slice(0, 180)}</p>
                  </button>
                ))}
                {matches.artifacts.map((a) => (
                  <button
                    className="panel"
                    key={a.id}
                    onClick={() => {
                      sq("");
                      setAISeed([]);
                      setAIArtifact(a.id);
                      go("ai");
                    }}
                  >
                    <span className="badge">AI {a.status}</span>
                    <h3>{a.title}</h3>
                    <p>{a.body.slice(0, 180)}</p>
                  </button>
                ))}
                {matches.courses.map((c) => (
                  <button
                    className="panel"
                    key={c.id}
                    onClick={() => openCourse(c.id)}
                  >
                    <span className="badge">Course</span>
                    <h3>{c.title}</h3>
                  </button>
                ))}
              </div>
              {!Object.values(matches).some((a) => a.length) && (
                <Empty title="Nothing found yet">
                  <p>Try a title, term, phrase or tag.</p>
                </Empty>
              )}
            </>
          ) : page === "home" ? (
            <Dashboard
              w={w}
              unfinished={unfinished}
              due={due}
              today={today}
              checked={checked}
              correct={correct}
              go={go}
              create={create}
              start={start}
              sScope={sScope}
              sSession={sSession}
              notify={notify}
              setCard={setCard}
              openCourse={openCourse}
            />
          ) : page === "sets" ? (
            <>
              <div className="page-top row between">
                <div>
                  <span className="eyebrow">MAKE KNOWLEDGE YOUR OWN</span>
                  <h1>
                    {scope === "favorite"
                      ? "Favorites"
                      : scope === "archived"
                        ? "Archived sets"
                        : w.folders.find((f) => f.id === scope)?.title ||
                          "Study sets"}
                  </h1>
                  <p className="muted">
                    {sets.length} sets · Start small. Keep what helps.
                  </p>
                </div>
                <div className="row">
                  <select
                    aria-label="Sort sets"
                    value={sort}
                    onChange={(e) => sSort(e.target.value)}
                  >
                    <option value="recent">Recently edited</option>
                    <option value="title">Title A–Z</option>
                  </select>
                  <button className="primary" onClick={create}>
                    <Plus size={18} />
                    Create set
                  </button>
                </div>
              </div>
              <div className="tabs">
                {[
                  ["all", "All sets"],
                  ["favorite", "Favorites"],
                  ["archived", "Archived"],
                ].map(([k, label]) => (
                  <button
                    key={k}
                    className={scope === k ? "active" : ""}
                    onClick={() => sScope(k)}
                  >
                    {label}
                  </button>
                ))}
                {w.folders.some((f) => f.id === scope) && (
                  <>
                    <button
                      onClick={() => {
                        const f = w.folders.find((f) => f.id === scope)!;
                        const title = prompt(
                          "Duplicate folder name",
                          f.title + " (copy)",
                        );
                        if (title?.trim()) {
                          const fid = id();
                          const copies = w.sets
                            .filter((s) => s.folderId === f.id)
                            .map((s) => ({
                              ...structuredClone(s),
                              id: id(),
                              folderId: fid,
                              demo: false,
                              cards: s.cards.map((c) => ({
                                ...structuredClone(c),
                                id: id(),
                                revision: 1,
                              })),
                            }));
                          mutate({
                            ...w,
                            folders: [...w.folders, { id: fid, title }],
                            sets: [...w.sets, ...copies],
                          });
                          sScope(fid);
                        }
                      }}
                    >
                      Duplicate folder
                    </button>
                    <button
                      onClick={() => {
                        mutate({
                          ...w,
                          folders: w.folders.map((f) =>
                            f.id === scope ? { ...f, archived: true } : f,
                          ),
                        });
                        sScope("archived");
                      }}
                    >
                      Archive folder
                    </button>
                    <button
                      className="danger"
                      onClick={() => {
                        if (
                          confirm(
                            "Delete this folder? Its sets will stay in your library.",
                          )
                        ) {
                          mutate({
                            ...w,
                            folders: w.folders.filter((f) => f.id !== scope),
                            sets: w.sets.map((s) =>
                              s.folderId === scope
                                ? { ...s, folderId: undefined }
                                : s,
                            ),
                          });
                          sScope("all");
                        }
                      }}
                    >
                      Delete folder
                    </button>
                  </>
                )}
              </div>
              {scope === "archived" &&
                w.folders
                  .filter((f) => f.archived)
                  .map((f) => (
                    <div className="panel row between" key={f.id}>
                      <span>Archived folder: {f.title}</span>
                      <button
                        onClick={() => {
                          mutate({
                            ...w,
                            folders: w.folders.map((x) =>
                              x.id === f.id ? { ...x, archived: false } : x,
                            ),
                          });
                          sScope(f.id);
                        }}
                      >
                        Unarchive folder
                      </button>
                    </div>
                  ))}
              <div className="set-grid">{sets.map(setCard)}</div>
              {!sets.length && (
                <Empty title="No sets here yet">
                  <button onClick={create}>Create a set</button>
                </Empty>
              )}
            </>
          ) : page === "set" && set ? (
            <SetPage
              set={set}
              w={w}
              unfinished={unfinished}
              setup={setup}
              go={go}
              sSession={sSession}
              updateSet={updateSet}
              duplicate={duplicate}
              deleteSet={deleteSet}
            />
          ) : page === "editor" && set ? (
            <Editor
              set={set}
              w={w}
              update={updateSet}
              back={() => go("set")}
              study={() => setup("Flashcards")}
              notify={notify}
            />
          ) : page === "setup" ? (
            <StudySetup
              key={mode + selected}
              w={w}
              setIds={[selected]}
              mode={mode}
              start={start}
              back={() => go(set ? "set" : "sets")}
            />
          ) : page === "study" && session ? (
            <Study
              s={session}
              w={w}
              change={changeSession}
              abandon={() => abandonSetTest(session)}
              back={() => {
                ss(session.setIds[0] || "");
                go(
                  w.sets.some((s) => s.id === session.setIds[0])
                    ? "set"
                    : "sets",
                );
              }}
              retry={(cards) => {
                const s = createSession(
                  w,
                  session.setIds,
                  cards.length ? "Write" : session.mode,
                  { ...session.options, filter: "all" },
                );
                if (cards.length) {
                  const qs = session.questions
                    .filter((q) => cards.includes(q.card.id))
                    .filter(
                      (q, i, qs) =>
                        qs.findIndex((x) => x.card.id === q.card.id) === i,
                    )
                    .map((q) => ({ ...q, id: id(), kind: "typed" as const }));
                  s.questions = qs;
                }
                if (s.questions.length) start(s);
                else
                  notify(
                    "The original cards are unavailable. Restore them or create a new set.",
                  );
              }}
              source={openSource}
              star={(cardId) =>
                mutate({
                  ...w,
                  sets: w.sets.map((s) => ({
                    ...s,
                    cards: s.cards.map((c) =>
                      c.id === cardId ? { ...c, starred: !c.starred } : c,
                    ),
                  })),
                })
              }
            />
          ) : page === "sources" ? (
            <Sources
              key={
                (sourceId || "") + (sourceRevision || "") + (sourcePage || "")
              }
              initialRevision={sourceRevision}
              initialPage={sourcePage}
              w={w}
              assist={assist}
              createQuestions={(source) => {
                setQuestionSeed(source);
                go("questions");
              }}
              selected={sourceId}
              change={mutate}
              open={openSource}
              notify={notify}
              createCards={(n) => {
                const s = newSet(n.title);
                s.cards = [
                  {
                    ...newCard(),
                    term: n.excerpt || n.title,
                    definition: n.body,
                    sourceId: n.sourceId,
                    authorship: n.authorship,
                    noteId: n.id,
                    sourceRevision: n.sourceRevision,
                    sourcePage: n.sourcePage,
                  },
                ];
                mutate({
                  ...w,
                  sets: [...w.sets, s],
                  notes: w.notes.some((x) => x.id === n.id)
                    ? w.notes.map((x) => (x.id === n.id ? n : x))
                    : [...w.notes, n],
                });
                ss(s.id);
                go("editor");
              }}
            />
          ) : page === "courses" ? (
            <Courses
              w={w}
              selected={courseId}
              assist={assist}
              change={(next) => {
                // Recorded course evidence must not be erased by an earlier snapshot.
                if (next.evidence !== w.evidence) {
                  sUndo(null);
                  sw(next);
                } else mutate(next);
              }}
              open={openCourse}
              read={openSource}
              study={(setId) => setup("Learn", setId)}
            />
          ) : page === "questions" ? (
            <Assessments
              w={w}
              change={(next) => {
                sUndo(null);
                sw(next);
              }}
              seed={questionSeed}
              openSource={openSource}
              assist={assist}
            />
          ) : page === "ai" ? (
            <AIWorkspace
              key={JSON.stringify(aiSeed) + aiArtifact}
              w={w}
              change={mutate}
              saveArtifact={(a) =>
                sw(
                  (current) =>
                    current && {
                      ...current,
                      artifacts: [...(current.artifacts || []), a],
                    },
                )
              }
              seed={aiSeed}
              initialArtifact={aiArtifact}
              openSource={openSource}
              openSet={(id) => {
                ss(id);
                go("set");
              }}
              openCourse={openCourse}
              openQuestions={() => go("questions")}
            />
          ) : page === "stats" ? (
            <ActivityPage
              w={w}
              allAttempts={allAttempts}
              checked={checked}
              correct={correct}
              known={known}
              due={due}
              reviews={reviews}
              activeCards={activeCards}
              sSession={sSession}
              go={go}
            />
          ) : page === "settings" ? (
            <SettingsPage
              w={w}
              due={due}
              estimate={estimate}
              persistent={persistent}
              sPersistent={sPersistent}
              mutate={mutate}
              sRestore={sRestore}
              notify={notify}
              go={go}
            />
          ) : (
            <Empty title="This item is no longer available">
              <button onClick={() => go("home")}>Return to overview</button>
            </Empty>
          )}
        </main>
        <footer>
          Lumen {appVersion} · A little room for big ideas.
          <span>Local-first. Yours to keep.</span>
        </footer>
      </div>
      {restore && (
        <Modal
          title="Review validated backup"
          close={() => {
            sRestore(null);
            sRestoreSettings(false);
          }}
        >
          <p>
            {restore.sets.length} sets ·{" "}
            {restore.sets.reduce((n, s) => n + s.cards.length, 0)} cards ·{" "}
            {restore.sessions.length} sessions · {restore.sources.length}{" "}
            sources · {restore.notes.length} notes
          </p>
          <p>
            This adds the backup's objects to your workspace in a single storage
            transaction. Conflicting IDs are rejected. Your current preferences
            and AI settings are kept unless you check the box below.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={restoreSettings}
              onChange={(e) => sRestoreSettings(e.target.checked)}
            />{" "}
            Also use this backup's preferences and AI settings (only for your
            own backup)
          </label>
          <button
            className="primary"
            onClick={() => {
              try {
                const next = merge(w, restore, {
                  settings: restoreSettings,
                });
                mutate(next);
                sRestore(null);
                sRestoreSettings(false);
                notify(
                  "Backup imported into your workspace. Watch for the saved status before closing.",
                );
              } catch (e) {
                notify((e as Error).message);
              }
            }}
          >
            Restore validated backup
          </button>
        </Modal>
      )}
    </div>
  );
}
