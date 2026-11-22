import { decideReadingImport, type OpenSource } from "./reading-intake";
import { ReadingReview } from "./ReadingReview";
import { PanelResize, usePanelWidth } from "./PanelResize";
import { addStarredSet, type StarredEntry } from "./starred-cards";
import { readPdfResume, writePdfResume } from "./pdf-resume";
import Tooltips from "./Tooltip";
import { peeks } from "./today";
import { Capture } from "./Capture";
import { CommandPalette } from "./CommandPalette";
import { CourseRail } from "./CourseRail";
import {
  readNavigation,
  writeNavigation,
  unlinkNoteFromCourse,
  type Navigation,
} from "./course-workspace";
import { activeTest, type QuestionSource } from "./assessment";
import { version as appVersion } from "../package.json";
import { defaultPalette, type Page } from "./model";
import { routes, verbs, verbOf, parseHash, toHash, isNewPlace, type Verb } from "./routes";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Home,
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
  CheckSquare,
  BookOpenText,
  ChartColumn,
  PanelLeftClose,
  PanelLeftOpen,
  LibraryBig,
} from "lucide-react";
import {
  type Workspace,
  type Course,
  type SetData,
  type Folder,
  type Session,
  type Mode,
  type Note,
  type Source,
  type ContextItem,
  type AIAction,
  newSet,
  newCard,
  id,
  defaults,
} from "./model";
import { download, merge } from "./storage";
import { getBlob, putBlobs, storageMode, storageNotice } from "./db";
import { exportBackup, inlineMedia, type ReadBackup } from "./backup";
import { backupStatus } from "./backup-reminder";
import { useAutoBackup } from "./AutoBackup";
import { createSession, lockedSetTest } from "./engine";
import { useWorkspace } from "./useWorkspace";
import { useAgentRequests } from "./useAgentRequests";
import { askConfirm, ConfirmHost } from "./confirm";
import { SetLibrary, manualOrder, placeSets } from "./SetLibrary";
import { TRASH_DAYS, trashSets } from "./trash";
import { TrashPage } from "./TrashPage";
import { dropTarget, useContextMenu } from "./organize";
import { workspaceStats, noStats } from "./stats";
import { StudySetup, modes } from "./StudySetup";
import type { ReaderState } from "./FolderReader";
import {
  StudyDecks, SetPage, Editor, Study, FolderReader, Sources, CourseHome, Courses,
  QuizHub, Assessments, AIWorkspace, ActivityPage, SettingsPage, preloadPages,
} from "./pages";
import { Rich, Modal, Empty, date, TextEntry } from "./ui";
import Today from "./TodayPage";
import { readSetMode, writeSetMode, dueCountIn, dueReviewSession } from "./study-mode";
const verbIcons: Record<Verb["id"], typeof Home> = {
  study: Home,
  practice: CheckSquare,
  library: BookOpenText,
  progress: ChartColumn,
};
export default function App() {
  const [page, sp] = useState<Page>("home"),
    [selected, ss] = useState(""),
    [sourceId, sSource] = useState<string | undefined>(),
    [courseId, sCourse] = useState<string | undefined>(),
    [mode, sm] = useState<Mode>("Flashcards"),
    [sessionId, sSession] = useState(""),
    [query, sq] = useState(""),
    [sort, sSortState] = useState(() => {
      try {
        return localStorage.getItem("lumen.set-sort.v1") || "recent";
      } catch {
        return "recent";
      }
    }),
    [scope, sScope] = useState("all"),
    [notice, sNotice] = useState(""),
    [menu, sMenu] = useState(false),
    [restore, sRestore] = useState<ReadBackup | null>(null),
    [restoreSettings, sRestoreSettings] = useState(false),
    [estimate, sEstimate] = useState(""),
    [persistent, sPersistent] = useState("Unknown");
  const sidebarWidth = usePanelWidth("lumen.sidebar.width", 238, 176, 360);
  const [readerState, setReaderState] = useState<ReaderState>({ folder: null, last: null });
  const [readerRequest, setReaderRequest] = useState(0);
  const [readerFocus, setReaderFocus] = useState(false);
  const [navigation, setNavigation] = useState(readNavigation);
  // The last tab used in each sidebar hub, so Practice reopens where you were.
  const [hubTabs, setHubTabs] = useState<Partial<Record<Verb["id"], Page>>>({});
  function setCourseExpanded(id: string, open: boolean) {
    setNavigation((n) => {
      const rest = (n.expanded ?? []).filter((x) => x !== id);
      return { ...n, expanded: open ? [...rest, id] : rest };
    });
  }
  const [capture, setCapture] = useState(false),
    [palette, setPalette] = useState(false),
    [shortcuts, setShortcuts] = useState(false);
  const [captureQuote, setCaptureQuote] = useState("");
  const hashOpened = useRef(false),
    launchHash = useRef(location.hash),
    lastHash = useRef(""),
    lastPlace = useRef<Navigation | undefined>(undefined);
  const [hashReady, setHashReady] = useState(false);
  const [captureFile, setCaptureFile] = useState<File | undefined>();
  const [captureReading, setCaptureReading] = useState(false);
  const [noteId, setNoteId] = useState<string | undefined>();
  const [collectionId, setCollectionId] = useState("");
  const [courseRename, setCourseRename] = useState<{ id: string; title: string } | null>(null);
  const sSort = (value: string) => {
    sSortState(value);
    try {
      localStorage.setItem("lumen.set-sort.v1", value);
    } catch {
      // The sort is a convenience; it works without storage.
    }
  };
  const [folderPrompt, setFolderPrompt] = useState<{
    action: "new" | "rename" | "duplicate";
    id?: string;
    initial?: string;
    // Sets to place in the folder once it is created.
    moveSets?: string[];
  } | null>(null);
  function position(): Navigation {
    return {
      page,
      selected,
      sourceId,
      sourceRevision,
      assignmentId,
      sourcePage,
      courseId,
      sessionId,
      noteId,
      mode,
    };
  }
  function restorePosition(n?: Navigation) {
    if (!n) return;
    sp(n.page as Page);
    ss(n.selected || "");
    sSource(n.sourceId);
    sCourse(n.courseId);
    setSourceRevision(n.sourceRevision);
    setAssignmentId(n.assignmentId);
    setSourcePage(n.sourcePage);
    sSession(n.sessionId || "");
    setNoteId(n.noteId);
    if (n.mode) sm(n.mode);
  }
  const [assignmentId, setAssignmentId] = useState<string>();
  const [sourcePage, setSourcePage] = useState<number | undefined>();
  const [sourceRevision, setSourceRevision] = useState<string | undefined>();
  const [questionSeed, setQuestionSeed] = useState<
    QuestionSource | undefined
  >();
  const [aiSeed, setAISeed] = useState<ContextItem[]>([]);
  const [aiArtifact, setAIArtifact] = useState("");
  const [aiChapter, setAIChapter] = useState("");
  const [aiObjective, setAIObjective] = useState("");
  const [aiBatch, setAIBatch] = useState("");
  const [aiFormat, setAIFormat] = useState("both");
  const [aiTarget, setAITarget] = useState<"course" | "nremt-emt">("course");
  const [aiAction, setAIAction] = useState<AIAction>();
  function assist(context: ContextItem[] = [], action?: AIAction) {
    setAISeed(context);
    setAIAction(action);
    setAIChapter("");
    setAIObjective("");
    setAIBatch(""); setAIFormat("both"); setAITarget("course");
    setAIArtifact("");
    sq("");
    go("ai");
  }
  const {
    w,
    undo,
    status,
    storageError,
    mutate,
    record,
    update,
    mutateLatest,
    external,
    changeSession,
    revert,
    persist,
  } = useWorkspace((state) => {
    const { current, positions } = readNavigation();
    for (const saved of [current, ...Object.values(positions)]) {
      if (saved?.page !== "sources" || saved.noteId || !saved.courseId || !saved.sourcePage) continue;
      const source = state.sources.find((item) => item.id === saved.sourceId);
      const revision = source?.revisions.find((item) => item.id === (saved.sourceRevision ?? source.current));
      const pages = revision?.extraction?.pages;
      if (source && revision && pages?.some((page) => page.number === saved.sourcePage) &&
          !readPdfResume(saved.courseId, source.id, revision.id, pages.length, saved.assignmentId)) {
        writePdfResume(saved.courseId, source.id, revision.id, { page: saved.sourcePage, view: "original" }, saved.assignmentId);
      }
    }
    const pendingSetTest = state.sessions.find(lockedSetTest);
    if (activeTest(state)) sp("quiz");
    else if (pendingSetTest) {
      sSession(pendingSetTest.id);
      sp("study");
    } else {
      const n = current;
      if (
        n &&
        (!n.courseId || state.courses.some((c) => c.id === n.courseId)) &&
        (!n.sessionId || state.sessions.some((s) => s.id === n.sessionId)) &&
        (!["set", "editor", "setup"].includes(n.page) ||
          state.sets.some((s) => s.id === n.selected))
      )
        restorePosition(n);
    }
    if (storageNotice()) sNotice(storageNotice());
  });
  useEffect(() => {
    if (w) {
      document.documentElement.dataset.theme = w.preferences.theme;
      document.documentElement.dataset.palette = w.preferences.palette ?? defaultPalette;
    }
  }, [w?.preferences.theme, w?.preferences.palette]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (document.querySelector("[role=dialog]")) return;
        if (w && !activeTest(w) && !w.sessions.some(lockedSetTest))
          setPalette(true);
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "c"
      ) {
        e.preventDefault();
        if (document.querySelector("[role=dialog]")) return;
        beginCapture();
      }
      const target = e.target as HTMLElement | null;
      if (
        e.key === "?" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !target?.closest("input, textarea, select, [contenteditable]") &&
        !document.querySelector("[role=dialog]") &&
        w &&
        !activeTest(w) &&
        !w.sessions.some(lockedSetTest)
      ) {
        e.preventDefault();
        setShortcuts(true);
      }
      if (e.key === "Escape") {
        setReaderFocus(false);
        sMenu(false);
        sq("");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => {
    if (!w) return;
    const current = position(),
      old = readNavigation();
    writeNavigation({
      ...navigation,
      current,
      positions:
        courseId && routes[page].courseScoped
          ? { ...old.positions, [courseId]: current }
          : old.positions,
    });
  }, [
    w,
    page,
    selected,
    sourceId,
    sourceRevision,
    sourcePage,
    courseId,
    sessionId,
    noteId,
    mode,
    navigation,
  ]);
  useEffect(() => {
    if (!w) return;
    const t = setTimeout(preloadPages, 0);
    return () => clearTimeout(t);
  }, [!!w]);
  // Browser history: every place in the app has a URL fragment (routes.ts), so
  // back/forward, reload and copied links return to it. Older single-key links
  // in notes (#course=…) still open through the original handlers.
  useEffect(() => {
    if (!w) return;
    const visit = () => {
      if (location.hash === lastHash.current) return;
      const parsed = parseHash(location.hash);
      if (parsed.kind === "none") return;
      if (activeTest(w) || w.sessions.some(lockedSetTest)) {
        if (hashOpened.current) {
          sNotice("Submit the active test before moving on.");
          history.replaceState(history.state, "", lastHash.current || location.pathname + location.search);
        }
        return;
      }
      if (parsed.kind === "legacy") {
        const params = parsed.params;
        const course = params.get("course"),
          source = params.get("source"),
          note = params.get("note"),
          set = params.get("set");
        if (course && w.courses.some((c) => c.id === course)) openCourse(course);
        else if (source && w.sources.some((s) => s.id === source))
          openSource(source);
        else if (note && w.notes.some((n) => n.id === note))
          openNote(w.notes.find((n) => n.id === note)!);
        else if (set && w.sets.some((s) => s.id === set))
          openSet(w.sets.find((s) => s.id === set)!);
        else if (params.has("capture")) beginCapture();
        return;
      }
      const n = { ...parsed.position };
      if (n.courseId && !w.courses.some((c) => c.id === n.courseId)) n.courseId = undefined;
      if (n.sourceId && !w.sources.some((s) => s.id === n.sourceId)) {
        n.sourceId = n.sourceRevision = n.noteId = n.assignmentId = undefined;
        n.sourcePage = undefined;
      }
      if (n.noteId && !w.notes.some((x) => x.id === n.noteId)) n.noteId = undefined;
      if (n.sessionId && !w.sessions.some((x) => x.id === n.sessionId)) n.sessionId = undefined;
      if (n.selected && !w.sets.some((x) => x.id === n.selected)) n.selected = undefined;
      if (["set", "editor", "setup", "study"].includes(n.page) && !n.selected) n.page = "sets";
      if (n.page === "study" && !n.sessionId) n.page = n.selected ? "set" : "sets";
      if (n.page === "reader" && !window.lumenDesktop?.reader) n.page = "home";
      restorePosition(n);
      if (n.page !== "ai") setAIAction(undefined);
      sMenu(false);
      sq("");
    };
    if (!hashOpened.current) {
      visit();
      hashOpened.current = true;
      setHashReady(true);
    }
    window.addEventListener("hashchange", visit);
    window.addEventListener("popstate", visit);
    return () => {
      window.removeEventListener("hashchange", visit);
      window.removeEventListener("popstate", visit);
    };
  });
  useEffect(() => {
    if (!w || !hashReady) return;
    const current = position(),
      hash = toHash(current);
    if (hash !== location.hash) {
      if (parseHash(location.hash).kind === "position" && isNewPlace(lastPlace.current, current))
        history.pushState(null, "", hash);
      else history.replaceState(history.state, "", hash);
    }
    lastHash.current = hash;
    lastPlace.current = current;
  }, [w, hashReady, page, selected, sourceId, sourceRevision, sourcePage, assignmentId, courseId, sessionId, noteId, mode]);
  useEffect(() => window.lumenDesktop?.reader?.onOpen(() => setReaderRequest((request) => request + 1)), []);
  useEffect(() => window.lumenDesktop?.reader?.onError(sNotice), []);
  const folderMenu = useContextMenu();
  useAgentRequests(
    w,
    (set) => external((current) => ({ ...current, sets: [...current.sets, set] })),
    sNotice,
    (draft) => {
      external((current) => current.readingImports?.some((item) => item.id === draft.id) ? current :
        ({ ...current, readingImports: [...(current.readingImports ?? []), draft] }));
      sNotice("A PDF is ready to review in Sources & notes.");
    },
    (location) => {
      if (!allowed() || document.querySelector("[role=dialog]")) return false;
      openSource(location.sourceId, location.revisionId, location.page, location);
      return true;
    },
  );
  useEffect(() => {
    const reader = window.lumenDesktop?.reader;
    if (!reader || !w) return;
    let active = true;
    void reader.state().then((state) => {
      if (!active) return;
      setReaderState(state);
      if (!state.folder && !readerRequest) return;
      if (!readerRequest && launchHash.current.length > 1) return;
      if (!allowed()) {
        if (readerRequest) sNotice("Finish the active test before opening a lesson.");
        return;
      }
      if (document.querySelector("[role=dialog]")) {
        if (readerRequest) sNotice("Close the current dialog before opening a lesson.");
        return;
      }
      sCourse(undefined);
      setNoteId(undefined);
      go("reader");
    }, (message) => {
      if (active) sNotice(String(message));
    });
    return () => { active = false; };
  }, [!!w, readerRequest]);
  useEffect(() => window.lumenDesktop?.onCapture(() => beginCapture()));
  useEffect(() =>
    window.lumenDesktop?.onFile((file) => {
      if (!allowed()) {
        sNotice("Finish the active test before opening a file.");
        return;
      }
      setCaptureFile(new File([new Uint8Array(file.bytes)], file.name));
      beginCapture();
    }),
  );
  useEffect(() => {
    if (w) window.lumenDesktop?.ready().catch((e) => sNotice(e.message));
  }, [!!w]);
  function beginCapture(reading = false) {
    if (document.querySelector("[role=dialog]") && !palette) {
      sNotice("Close the current dialog before opening quick capture.");
      return;
    }
    if (!w || activeTest(w) || w.sessions.some(lockedSetTest)) {
      sNotice(
        "Finish the active test before capturing or opening other material.",
      );
      return;
    }
    const selection = window.getSelection();
    setCaptureQuote(
      page === "sources" &&
        selection?.anchorNode &&
        document.querySelector(".source-reader")?.contains(selection.anchorNode)
        ? selection.toString().slice(0, 20000)
        : "",
    );
    setPalette(false);
    setCaptureReading(reading);
    setCapture(true);
  }
  function keepCapture(note: Note, source?: Source) {
    update((current) => {
      if (activeTest(current) || current.sessions.some(lockedSetTest)) {
        sNotice("Capture was not saved because a test is now active.");
        return current;
      }
      if (current.notes.some((n) => n.id === note.id)) return current;
      return {
        ...current,
        notes: [...current.notes, note],
        sources: source ? [...current.sources, source] : current.sources,
      };
    });
    sNotice("Capture added. Check the save bar before closing.");
  }
  function openNote(note: Note) {
    if (!allowed()) return;
    setAssignmentId(undefined);
    sSource(note.sourceId);
    setSourceRevision(note.sourceRevision);
    setSourcePage(note.sourcePage);
    setNoteId(note.id);
    go("sources");
  }
  function allowed() {
    return !!w && !activeTest(w) && !w.sessions.some(lockedSetTest);
  }
  const notify = (message: string) => sNotice(message);
  useAutoBackup(w, notify);
  const openSetTest = w?.sessions.find(lockedSetTest);
  const go = (p: Page) => {
    if (w && activeTest(w) && !routes[p].duringTest) {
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
    if (p !== "ai") setAIAction(undefined);
    sMenu(false);
    sq("");
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const v = verbOf(page);
    if (v?.tabs?.includes(page)) setHubTabs((t) => (t[v.id] === page ? t : { ...t, [v.id]: page }));
  }, [page]);
  function openSet(s: SetData) {
    if (!allowed()) return;
    ss(s.id);
    go("set");
  }
  // Reader stars become ordinary cards so they are reviewed, scheduled and backed up.
  function addStarred(title: string, entries: StarredEntry[]) {
    if (!w) return undefined;
    const result = addStarredSet(w.sets, title, entries);
    mutate({ ...w, sets: result.sets });
    return result;
  }
  function create() {
    if (!w || !allowed()) return;
    const s = newSet();
    mutate({ ...w, sets: [...w.sets, s] });
    ss(s.id);
    go("editor");
  }
  const openSource: OpenSource = (source, revision, page, reading) => {
    if (!allowed()) return;
    setNoteId(undefined);
    setAssignmentId(reading?.assignmentId);
    if (reading) sCourse(reading.courseId);
    sSource(source);
    setSourceRevision(revision);
    setSourcePage(page);
    go("sources");
  };
  function openCourseTab(course: Course, tab: string) {
    if (!allowed()) return;
    sCourse(course.id);
    setNavigation((n) => ({
      ...n,
      tabs: { ...n.tabs, [course.id]: tab },
      recent: [course.id, ...n.recent.filter((id) => id !== course.id)],
    }));
    go("courses");
  }
  function openCourse(course?: string) {
    if (!allowed()) return;
    const saved = course ? readNavigation().positions[course] : undefined;
    if (saved && ["courses", "sources", "set"].includes(saved.page))
      restorePosition({ ...saved, courseId: course });
    else {
      sCourse(course);
      go("courses");
    }
    sq("");
    sMenu(false);
    if (course)
      setNavigation((n) => ({
        ...n,
        recent: [course, ...n.recent.filter((x) => x !== course)].slice(0, 12),
      }));
  }
  function setup(m: Mode, setId = selected) {
    if (!allowed()) return;
    writeSetMode(setId, m);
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
  async function deleteSets(ids: string[]) {
    const chosen = w?.sets.filter((x) => ids.includes(x.id)) ?? [];
    if (!chosen.length) return;
    const one = chosen.length === 1;
    if (
      !(await askConfirm(
        one
          ? `Delete “${chosen[0].title}”? It stays in Recently deleted for ${TRASH_DAYS} days, and its saved responses remain in history.`
          : `Delete ${chosen.length} sets? They stay in Recently deleted for ${TRASH_DAYS} days, and their saved responses remain in history.`,
        { title: one ? "Delete set" : "Delete sets", confirmLabel: one ? "Delete set" : `Delete ${chosen.length} sets`, danger: true },
      ))
    )
      return;
    mutateLatest((current) => trashSets(current, ids));
    if (page === "set" || page === "editor") go("sets");
    notify(`${one ? "Set" : chosen.length + " sets"} moved to Recently deleted.`);
  }
  const deleteSet = (s: SetData) => deleteSets([s.id]);
  // Organizing writes apply to the latest workspace and stay undoable.
  function changeSets(ids: string[], patch: (s: SetData) => Partial<SetData>) {
    mutateLatest((current) => ({
      ...current,
      sets: current.sets.map((x) => (ids.includes(x.id) ? { ...x, ...patch(x) } : x)),
    }));
  }
  const named = (ids: string[]) => {
    const chosen = w?.sets.filter((x) => ids.includes(x.id)) ?? [];
    return chosen.length === 1 ? `“${chosen[0].title}”` : `${chosen.length} sets`;
  };
  function moveSets(ids: string[], folderId: string | undefined) {
    changeSets(ids, () => ({ folderId }));
    const folder = w?.folders.find((f) => f.id === folderId);
    notify(folder ? `Moved ${named(ids)} to ${folder.title}.` : `Moved ${named(ids)} out of ${ids.length === 1 ? "its folder" : "their folders"}.`);
  }
  // Drop targets: a folder (sidebar or section), "unfiled", the Favorites or Archived tab.
  function dropSets(ids: string[], target: string) {
    if (!ids.length || !allowed()) return;
    if (target.startsWith("folder:")) moveSets(ids, target.slice(7));
    else if (target === "unfiled") moveSets(ids, undefined);
    else if (target === "trash") void deleteSets(ids);
    else if (target === "favorite") {
      changeSets(ids, () => ({ favorite: true }));
      notify(`Added ${named(ids)} to favorites.`);
    } else if (target === "archived") {
      changeSets(ids, () => ({ archived: true }));
      notify(`Archived ${named(ids)}. Undo is available in the save bar.`);
    }
  }
  // Your own order is one ranking across all sets. Placing sets next to another also
  // puts them in that set's folder. Positions are rewritten only where they change.
  function reorderSets(ids: string[], targetId: string, side: "before" | "after") {
    if (!allowed() || ids.includes(targetId)) return;
    mutateLatest((current) => ({ ...current, sets: placeSets(current.sets, ids, targetId, side) }));
    if (sort !== "manual") sSort("manual");
  }
  function archiveFolder(folderId: string, archived: boolean) {
    mutateLatest((current) => ({
      ...current,
      folders: current.folders.map((f) => (f.id === folderId ? { ...f, archived } : f)),
    }));
  }
  async function deleteFolder(folderId: string) {
    if (
      !(await askConfirm("Delete this folder? Its sets will stay in your library.", {
        title: "Delete folder",
        confirmLabel: "Delete folder",
        danger: true,
      }))
    )
      return;
    mutateLatest((current) => ({
      ...current,
      folders: current.folders.filter((f) => f.id !== folderId),
      sets: current.sets.map((s) => (s.folderId === folderId ? { ...s, folderId: undefined } : s)),
    }));
    if (scope === folderId) sScope("all");
  }
  function toggleCoursePin(course: Course) {
    setNavigation((n) => ({
      ...n,
      pins: n.pins.includes(course.id)
        ? n.pins.filter((id) => id !== course.id)
        : [...n.pins, course.id],
    }));
  }
  async function deleteCourse(course: Course) {
    if (
      !w ||
      !allowed() ||
      !(await askConfirm(
        `Delete “${course.title}” from your courses? Its sources, notes, study sets and past responses stay in your workspace. You can undo this change.`,
        { title: "Delete course", confirmLabel: "Delete course", danger: true },
      ))
    )
      return;
    const link = `](#course=${encodeURIComponent(course.id)})`;
    mutateLatest((current) => ({
      ...current,
      courses: current.courses.filter((item) => item.id !== course.id),
      notes: current.notes.map((note) =>
        note.body.includes(link) ? unlinkNoteFromCourse(note, course) : note,
      ),
    }));
    if (courseId === course.id) {
      sCourse(undefined);
      go("courses");
    }
    notify("Course deleted. Undo is available in the save bar.");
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
  const showsStats = page === "home" || page === "stats" || page === "settings";
  const stats = useMemo(
    () => (w && showsStats ? workspaceStats(w) : null),
    [page, showsStats, w?.sessions, w?.sets, w?.reviews],
  );
  if (!w)
    return (
      <div className="loading">
        <img className="brand-mark brand-art" src="/icons/lumen-192.png" alt="" />
        <h1>Lumen</h1>
        <p>{status}</p>
      </div>
    );
  const set = w.sets.find((s) => s.id === selected),
    session = w.sessions.find((s) => s.id === sessionId);
  // Figures for the dashboard, activity and settings pages only; typing elsewhere skips them.
  const {
    allAttempts,
    checked,
    correct,
    known,
    activeCards,
    reviews,
    due,
    today,
  } = stats || noStats;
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
      sort === "manual" ? manualOrder(a, b) : sort === "title" ? a.title.localeCompare(b.title) : b.updated - a.updated,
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
  const folderItems = (f: Folder) => [
    { label: "Open", action: () => { sScope(f.id); go("sets"); } },
    { label: "Rename…", action: () => setFolderPrompt({ action: "rename", id: f.id, initial: f.title }) },
    { label: "Duplicate…", action: () => setFolderPrompt({ action: "duplicate", id: f.id, initial: f.title + " (copy)" }) },
    { label: "Archive", action: () => archiveFolder(f.id, true) },
    { label: "Delete folder…", danger: true, action: () => void deleteFolder(f.id) },
  ];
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
      <button
        className="set-title-button"
        data-tip={w ? peeks(w).set(s) : undefined}
        onClick={() => openSet(s)}
      >
        <h3>{s.title}</h3>
        {s.description && <p>{s.description}</p>}
      </button>
      <div className="row between tile-footer">
        <span className="muted small">
          {s.demo ? "Original demo" : "Edited " + date(s.updated)}
        </span>
        <button className="quiet" onClick={() => setup(readSetMode(s.id), s.id)}>
          Study · {readSetMode(s.id)} <ArrowRight size={16} />
        </button>
      </div>
    </article>
  );
  // One highlight at a time: an open course owns it (in the course list);
  // otherwise the verb whose group holds the current page.
  const inCourse = !!courseId && !!w?.courses.some((c) => c.id === courseId);
  const activeVerb = inCourse ? undefined : verbOf(page);
  const hubOf = activeVerb?.tabs?.includes(page) ? activeVerb : undefined;
  const reachable = (p: Page) => !routes[p].desktopOnly || !!window.lumenDesktop?.reader;
  function openPage(p: Page) {
    if (!allowed() && !routes[p].duringTest) {
      go(p);
      return;
    }
    sCourse(undefined);
    setNoteId(undefined);
    if (p === "sets") sScope("all");
    if (p === "sources") sSource(undefined);
    if (p === "ai") {
      assist();
      return;
    }
    go(p);
  }
  function openVerb(v: Verb) {
    if (!v.tabs) return openPage(v.pages[0]);
    const tabs = v.tabs.filter(reachable);
    const remembered = hubTabs[v.id];
    const target = !allowed()
      ? tabs.find((p) => routes[p].duringTest) ?? tabs[0]
      : remembered && tabs.includes(remembered) ? remembered : tabs[0];
    openPage(target);
  }
  const backup = backupStatus(w);
  const rail = !!navigation.collapsed;
  return (
    <div className="app-shell" style={{ "--sidebar-width": `${sidebarWidth.width}px` } as React.CSSProperties} data-reading-focus={page === "reader" && readerFocus && !matches && !!readerState.last || undefined} data-rail={rail || undefined}>
      <Tooltips />
      <ConfirmHost />
      {folderMenu.element}
      <a className="skip-link" href="#main-content">
        Skip to learning content
      </a>
      <aside id="workspace-sidebar" className={"sidebar " + (menu ? "open" : "")}>
        <div className="sidebar-head">
          <button className="brand" aria-label={rail ? "Lumen" : undefined} onClick={() => go("home")}>
            <img className="brand-mark brand-art" src="/icons/lumen-192.png" alt="" />
            <span className="rail-label">Lumen</span>
            <span className="brand-dot" aria-hidden="true">.</span>
          </button>
          <button
            className="quiet icon sidebar-collapse"
            aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
            aria-controls="workspace-sidebar"
            aria-expanded={!rail}
            onClick={() => setNavigation((n) => ({ ...n, collapsed: !rail }))}
          >
            {rail ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>
        <div className="sidebar-actions">
          <button
            className="sidebar-search"
            aria-label={rail ? "Search or do…" : undefined}
            data-tip="Search or run a command"
            data-keys="⌘K"
            disabled={!allowed()}
            onClick={() => setPalette(true)}
          >
            <Search size={15} aria-hidden="true" />
            <span className="rail-label">Search or do…</span>
            <kbd aria-hidden="true">⌘K</kbd>
          </button>
          <button
            className="sidebar-capture"
            aria-label="Quick capture"
            disabled={!allowed()}
            onClick={() => beginCapture()}
          >
            <Plus size={17} />
          </button>
        </div>
        <nav className="sidebar-nav" aria-label="Workspace">
          {verbs.map((v) => {
            const Icon = verbIcons[v.id];
            const active = activeVerb?.id === v.id;
            return (
              <button
                key={v.id}
                className={active ? "nav-active" : ""}
                aria-current={active ? "page" : undefined}
                data-tip={rail ? v.label : undefined}
                onClick={() => openVerb(v)}
              >
                <Icon size={18} />
                <span className="rail-label">{v.label}</span>
              </button>
            );
          })}
          <button
            className={"rail-only" + (page === "courses" ? " nav-active" : "")}
            aria-current={page === "courses" ? "page" : undefined}
            data-tip="Courses"
            disabled={!allowed()}
            onClick={() => openPage("courses")}
          >
            <LibraryBig size={18} />
            <span className="rail-label">Courses</span>
          </button>
        </nav>
        <CourseRail
          courses={w.courses}
          selected={courseId}
          activeTab={page === "courses" && courseId ? navigation.tabs[courseId] || "Overview" : undefined}
          pins={navigation.pins}
          recent={navigation.recent}
          expanded={navigation.expanded ?? []}
          disabled={!allowed()}
          listActive={page === "courses" && !inCourse}
          openList={() => openPage("courses")}
          open={(course) => {
            openCourse(course.id);
            setCourseExpanded(course.id, true);
          }}
          toggle={(course) =>
            setCourseExpanded(course.id, !(navigation.expanded ?? []).includes(course.id))
          }
          openTab={(course, tab) => openCourseTab(course, tab)}
          readings={(course) => openCourseTab(course, "Sources & notes")}
          todayReadings={(course) => openCourseTab(course, "Reading schedule")}
          pin={toggleCoursePin}
          rename={(course) => setCourseRename({ id: course.id, title: course.title })}
          remove={deleteCourse}
          peek={(course) => peeks(w).course(course)}
        />
        <div className="row between sidebar-folders">
          <span className="sidebar-caption">FOLDERS</span>
          <button
            className="quiet icon"
            aria-label="Create folder"
            onClick={() => setFolderPrompt({ action: "new" })}
          >
            <Plus size={16} />
          </button>
        </div>
        <div className="folder-list" role="region" aria-label="Folders" tabIndex={0}>
          {w.folders
            .filter((f) => !f.archived)
            .map((f) => (
              <div className="row folder-row" key={f.id} {...dropTarget("folder:" + f.id, "set")}>
                <button
                  className="folder-link"
                  onClick={() => {
                    sScope(f.id);
                    go("sets");
                  }}
                  {...folderMenu.keys(f.title, () => folderItems(f))}
                >
                  <FolderIcon size={16} />
                  {f.title}
                </button>
                {folderMenu.trigger(f.title, () => folderItems(f))}
              </div>
            ))}
        </div>
        <div className="sidebar-bottom">
          <button
            className={page === "trash" ? "nav-active" : ""}
            aria-label={rail ? "Recently deleted" : undefined}
            data-tip={rail ? "Recently deleted" : undefined}
            onClick={() => go("trash")}
            {...dropTarget("trash", "set note")}
          >
            <Trash2 size={18} />
            <span className="rail-label">Recently deleted</span>
            {!!w.trash?.length && <span className="nav-count">{w.trash.length}</span>}
          </button>
          <button
            className="sidebar-backup"
            aria-label={rail ? backup.label : undefined}
            data-tip={rail ? backup.label : undefined}
            data-stale={backup.stale || undefined}
            onClick={() => go("settings")}
          >
            <span className="status-dot" aria-hidden="true" />
            <span className="rail-label">{backup.label}</span>
          </button>
          <button
            className={page === "settings" ? "nav-active" : ""}
            aria-current={page === "settings" ? "page" : undefined}
            aria-label={rail ? "Settings & backup" : undefined}
            data-tip={rail ? "Settings & backup" : undefined}
            onClick={() => go("settings")}
          >
            <Settings size={18} />
            <span className="rail-label">Settings & backup</span>
          </button>
        </div>
      </aside>
      <PanelResize panel={sidebarWidth} label="Resize navigation panel" controls="workspace-sidebar" side="left" className="sidebar-resize" />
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
          </div>
          <div className="row header-right">
            <button
              className="quiet"
              disabled={!allowed()}
              onClick={() => setPalette(true)}
              aria-label="Open command palette ⌘ K"
            >
              ⌘ K
            </button>
            <button
              className="capture-button"
              disabled={!allowed()}
              onClick={() => beginCapture()}
            >
              Quick capture
            </button>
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
            <button className="primary" aria-label="Create set" disabled={!allowed()} onClick={create}>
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
          {backupStatus(w).stale && (
            <button className="quiet small" onClick={() => go("settings")}>
              {backupStatus(w).label}. Back up
            </button>
          )}
          {undo && !openSetTest && (
            <button className="quiet small" onClick={revert}>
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
                onClick={async () => {
                  // Media unreadable from storage is listed as missing in the draft.
                  const b = await exportBackup(w, (h) =>
                    getBlob(h).catch(() => undefined),
                  );
                  download("lumen-unsaved-draft.lumen.zip", b.blob);
                }}
              >
                Export draft
              </button>
            </>
          )}
        </div>
        {notice && (
          <div className="notice" role="status">
            {notice}
            {page !== "sources" && allowed() && w.readingImports?.some((draft) => draft.status === "pending") && (
              <button className="quiet small" onClick={() => openSource()}>Review reading imports</button>
            )}
            {undo && /^Deleted /.test(notice) && (
              <button
                className="quiet small"
                onClick={() => {
                  revert();
                  sNotice("");
                }}
              >
                Undo
              </button>
            )}
            <button aria-label="Dismiss message" onClick={() => sNotice("")}>
              ✕
            </button>
          </div>
        )}
        {courseId && w.courses.some((c) => c.id === courseId) && (
          <div className="course-breadcrumb">
            <button
              className="quiet"
              disabled={!allowed()}
              onClick={() => {
                sp("courses");
                sq("");
              }}
            >
              ← {w.courses.find((c) => c.id === courseId)!.title}
            </button>
            <span>
              {page === "courses"
                ? "Course home"
                : page === "sources"
                  ? "Sources & notes"
                  : page === "questions" || page === "quiz"
                    ? "Practice & questions"
                    : "Study workspace"}
            </span>
            <button
              className="quiet"
              disabled={!allowed()}
              onClick={() => {
                sCourse(undefined);
                go("home");
              }}
            >
              All workspace
            </button>
          </div>
        )}
        {window.lumenDesktop && (
          <div className="desktop-profile-note">
            Desktop workspace · separate from browser data. Use Settings &
            backup to transfer your work.
          </div>
        )}
        <main id="main-content" tabIndex={-1}>
          {hubOf && !matches && (
            <div className="hub-tabs" role="group" aria-label={`${hubOf.label} sections`}>
              {hubOf.tabs!.filter(reachable).map((p) => (
                <button
                  key={p}
                  aria-pressed={page === p}
                  className={page === p ? "active" : ""}
                  onClick={() => openPage(p)}
                >
                  {routes[p].label}
                </button>
              ))}
            </div>
          )}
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
          <Suspense fallback={<p className="muted page-loading" role="status">Loading…</p>}>
          {matches ? (
            <>
              <div className="page-top">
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
                    onClick={() => openNote(n)}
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
                      setAIChapter(""); setAIObjective(""); setAIBatch(""); setAIFormat("both"); setAITarget("course");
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
            <StudyDecks w={w} change={record} start={start} resumeSession={id => { sSession(id); go("study"); }} openSource={openSource}
              openCourse={openCourse} manage={() => go("questions")} add={() => go("sources")}
              header={<Today w={w} change={mutate} start={start} read={openSource} openNote={openNote}
                openSchedule={(course) => openCourseTab(course, "Reading schedule")}
                manage={() => go("questions")} add={() => go("sources")} />} />
          ) : page === "sets" ? (
            <>
              <div className="page-top row between">
                <div>
                  <h1>
                    {scope === "favorite"
                      ? "Favorites"
                      : scope === "archived"
                        ? "Archived sets"
                        : w.folders.find((f) => f.id === scope)?.title ||
                          "Study sets"}
                  </h1>
                  <p className="muted">
                    {sets.length} {sets.length === 1 ? "set" : "sets"}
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
                    <option value="manual">Your order</option>
                  </select>
                  <button className="primary" aria-label="Create set" onClick={create}>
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
                    {...(k !== "all" ? dropTarget(k, "set") : {})}
                  >
                    {label}
                  </button>
                ))}
                {w.folders.some((f) => f.id === scope) && (
                  <>
                    <button
                      onClick={() =>
                        setFolderPrompt({
                          action: "duplicate",
                          id: scope,
                          initial:
                            (w.folders.find((f) => f.id === scope)?.title ||
                              "Folder") + " (copy)",
                        })
                      }
                    >
                      Duplicate folder
                    </button>
                    <button
                      onClick={() => {
                        archiveFolder(scope, true);
                        sScope("archived");
                      }}
                    >
                      Archive folder
                    </button>
                    <button
                      className="danger"
                      onClick={() => void deleteFolder(scope)}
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
              <SetLibrary
                sets={sets}
                folders={w.folders}
                grouped={!w.folders.some((f) => f.id === scope)}
                enabled={allowed()}
                manual={sort === "manual"}
                actions={{
                  open: openSet,
                  study: (s) => setup("Flashcards", s.id),
                  edit: (s) => {
                    ss(s.id);
                    go("editor");
                  },
                  favorite: (ids, favorite) => changeSets(ids, () => ({ favorite })),
                  duplicate,
                  archive: (ids, archived) => {
                    changeSets(ids, () => ({ archived }));
                    notify(archived ? `Archived ${named(ids)}.` : `Restored ${named(ids)} from the archive.`);
                  },
                  remove: (ids) => void deleteSets(ids),
                  move: moveSets,
                  newFolder: (ids) => setFolderPrompt({ action: "new", moveSets: ids }),
                  drop: dropSets,
                  reorder: reorderSets,
                }}
              />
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
              notify={notify}
            />
          ) : page === "editor" && set ? (
            <Editor
              set={set}
              w={w}
              update={updateSet}
              updateLatest={(setId, fn) =>
                mutateLatest((current) => ({
                  ...current,
                  sets: current.sets.map((x) => (x.id === setId ? fn(x) : x)),
                }))
              }
              back={() => go("set")}
              study={() => setup(readSetMode(set.id))}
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
              reviewDue={() => {
                const next = dueReviewSession(w, session.setIds);
                if (next) start(next);
              }}
              dueCount={dueCountIn(w, session.setIds)}
              today={() => go("home")}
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
          ) : page === "reader" && window.lumenDesktop?.reader ? (
            <FolderReader
              key={readerState.folder}
              state={readerState}
              change={setReaderState}
              focused={readerFocus}
              toggleFocus={() => setReaderFocus((focused) => !focused)}
              starredSet={{ add: addStarred, open: openSet }}
            />
          ) : page === "sources" ? (
            <>
            <ReadingReview drafts={w.readingImports ?? []} courses={w.courses} decide={(id, accept) => {
              if (!allowed()) return;
              external((current) => decideReadingImport(current, id, accept));
            }} />
            <Sources
              activeCourseId={courseId}
              onReadingSchedule={courseId ? () => {
                const course = w.courses.find((entry) => entry.id === courseId);
                if (course) openCourseTab(course, "Reading schedule");
              } : undefined}
              onAddCourseSource={courseId ? () => beginCapture(true) : undefined}
              onPageChange={setSourcePage}
              key={
                (courseId || "") +
                (sourceId || "") +
                (sourceRevision || "") +
                (assignmentId || "") +
                (noteId || "")
              }
              onNoteClose={() => setNoteId(undefined)}
              initialNoteId={noteId}
              initialRevision={sourceRevision}
              initialAssignmentId={assignmentId}
              initialPage={sourcePage}
              w={w}
              assist={assist}
              createQuestions={(source) => {
                setQuestionSeed(source);
                go("questions");
              }}
              selected={sourceId}
              change={mutate}
              changeLatest={mutateLatest}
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
            </>
          ) : page === "courses" ? (
            courseId && w.courses.find((c) => c.id === courseId) ? (
              <CourseHome
                key={courseId}
                w={w}
                course={w.courses.find((c) => c.id === courseId)!}
                tab={navigation.tabs[courseId] || "Overview"}
                onTab={(tab) =>
                  setNavigation((n) => ({
                    ...n,
                    tabs: { ...n.tabs, [courseId]: tab },
                  }))
                }
                pinned={navigation.pins.includes(courseId)}
                onPin={() => toggleCoursePin(w.courses.find((c) => c.id === courseId)!)}
                read={openSource}
                note={openNote}
                capture={beginCapture}
                addReading={() => beginCapture(true)}
                onDelete={deleteCourse}
                change={mutate}
                recordPractice={record}
                generatePractice={(source, objective) => {
                  setAISeed([source]);
                  setAIChapter("");
                  setAIObjective(objective);
                  setAIBatch(""); setAIFormat("both"); setAITarget("course");
                  setAIArtifact("");
                  go("ai");
                }}
                generateIntake={(sources, request, format, target) => {
                  setAISeed(sources); setAIChapter(""); setAIObjective("");
                  setAIBatch(request); setAIFormat(format); setAITarget(target);
                  setAIArtifact(""); go("ai");
                }}
                study={(s) => setup("Learn", s.id)}
                resume={(s) => {
                  sSession(s.id);
                  go("study");
                }}
                questions={(id) => {
                  setCollectionId(id);
                  setQuestionSeed(undefined);
                  go("questions");
                }}
                artifact={(id) => {
                  setAIArtifact(id);
                  setAISeed([]);
                  setAIChapter(""); setAIObjective(""); setAIBatch(""); setAIFormat("both"); setAITarget("course");
                  go("ai");
                }}
              >
                <Courses
                  embedded
                  w={w}
                  selected={courseId}
                  assist={assist}
                  change={(next) => {
                    // Recorded course evidence must not be erased by an earlier snapshot.
                    if (next.evidence !== w.evidence) record(next);
                    else mutate(next);
                  }}
                  open={openCourse}
                  read={openSource}
                  study={(setId) => setup("Learn", setId)}
                />
              </CourseHome>
            ) : (
              <Courses
                w={w}
                selected={courseId}
                assist={assist}
                change={(next) => {
                  // Recorded course evidence must not be erased by an earlier snapshot.
                  if (next.evidence !== w.evidence) record(next);
                  else mutate(next);
                }}
                open={openCourse}
                read={openSource}
                study={(setId) => setup("Learn", setId)}
              />
            )
          ) : page === "quiz" ? (
            <QuizHub
              w={w}
              change={record}
              openSource={openSource}
              openQuestions={() => { setCollectionId(""); setQuestionSeed(undefined); go("questions"); }}
              openCourse={(id) => { openCourse(id); setNavigation((n) => ({ ...n, tabs: { ...n.tabs, [id]: "Practice & questions" } })); }}
              browseSets={() => { sScope("all"); go("sets"); }}
              notify={notify}
              generateChapter={(chapter, source, objective) => {
                setAISeed([source]);
                setAIChapter(String(chapter));
                setAIObjective(objective || "");
                setAIBatch(""); setAIFormat("both"); setAITarget("course");
                setAIArtifact("");
                go("ai");
              }}
            />
          ) : page === "questions" ? (
            <Assessments
              key={collectionId}
              initialCollectionId={collectionId}
              w={w}
              change={record}
              seed={questionSeed}
              openSource={openSource}
              assist={assist}
            />
          ) : page === "ai" ? (
            <AIWorkspace
              key={JSON.stringify(aiSeed) + aiArtifact + aiChapter + aiObjective + aiBatch + aiFormat + aiTarget + aiAction}
              w={w}
              change={mutate}
              saveArtifact={(a) =>
                update((current) => ({
                  ...current,
                  artifacts: [...(current.artifacts || []), a],
                }))
              }
              seed={aiSeed}
              initialArtifact={aiArtifact}
              initialChapter={aiChapter}
              initialRequest={aiBatch || (aiObjective ? `Create questions for this objective: ${aiObjective}` : "")}
              initialAction={aiAction}
              initialFormat={aiFormat}
              initialTarget={aiTarget}
              openSource={openSource}
              openSet={(id) => {
                ss(id);
                go("set");
              }}
              openCourse={openCourse}
              openQuestions={() => go("questions")}
              openSettings={() => go("settings")}
            />
          ) : page === "trash" ? (
            <TrashPage w={w} mutateLatest={mutateLatest} notify={notify} />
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
              start={start}
            />
          ) : page === "settings" ? (
            <SettingsPage
              w={w}
              due={due}
              estimate={estimate}
              persistent={persistent}
              sPersistent={sPersistent}
              mutate={mutate}
              mutateLatest={mutateLatest}
              sRestore={sRestore}
              notify={notify}
              go={go}
              undo={undo}
            />
          ) : (
            <Empty title="This item is no longer available">
              <button onClick={() => go("home")}>Return to overview</button>
            </Empty>
          )}
          </Suspense>
        </main>
        <footer>
          Lumen {appVersion} · A little room for big ideas.
          <span>Local-first. Yours to keep.</span>
        </footer>
      </div>
      {capture && allowed() && (
        <Capture
          initialFile={captureFile}
          reading={captureReading}
          w={w}
          courseId={courseId}
          sourceId={page === "sources" ? sourceId : undefined}
          revision={
            page === "sources"
              ? sourceRevision ||
                w.sources.find((s) => s.id === sourceId)?.current
              : undefined
          }
          page={sourcePage}
          quote={captureQuote}
          change={keepCapture}
          close={() => {
            setCapture(false);
            setCaptureFile(undefined);
          }}
        />
      )}
      {palette && allowed() && (
        <CommandPalette
          w={w}
          close={() => setPalette(false)}
          capture={beginCapture}
          course={openCourse}
          set={(id) => openSet(w.sets.find((s) => s.id === id)!)}
          source={openSource}
          note={(id) => openNote(w.notes.find((n) => n.id === id)!)}
          questions={() => go("questions")}
          settings={() => go("settings")}
        />
      )}
      {shortcuts && (
        <Modal title="Keyboard shortcuts" close={() => setShortcuts(false)}>
          <dl className="shortcut-list">
            {[
              ["⌘/Ctrl K", "Search courses, sets, sources and notes"],
              ["⌘/Ctrl Shift C", "Quick capture"],
              ["?", "This list (outside text fields)"],
              ["Esc", "Close a dialog or menu"],
              ["[[Title]]", "In a note: link to another note"],
              ["#topic/sub", "In a note: tag it, and its parent tag"],
            ].map(([k, d]) => (
              <div className="row" key={k}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{d}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
      {courseRename && allowed() && (
        <Modal title="Rename course" close={() => setCourseRename(null)}>
          <form onSubmit={(event) => {
            event.preventDefault();
            const title = courseRename.title.trim();
            if (!title) return;
            mutate({
              ...w,
              courses: w.courses.map((course) => course.id === courseRename.id ? { ...course, title } : course),
            }, true);
            setCourseRename(null);
          }}>
            <label>
              Course title
              <input maxLength={300} value={courseRename.title} onChange={(event) =>
                setCourseRename({ ...courseRename, title: event.target.value })
              } />
            </label>
            <button className="primary" disabled={!courseRename.title.trim()}>Save name</button>
          </form>
        </Modal>
      )}
      {folderPrompt && (
        <TextEntry
          title={
            folderPrompt.action === "new"
              ? "New folder"
              : folderPrompt.action === "rename"
                ? "Rename folder"
                : "Duplicate folder"
          }
          initial={folderPrompt.initial}
          close={() => setFolderPrompt(null)}
          submit={(title) => {
            if (folderPrompt.action === "new") {
              const fid = id();
              const moving = folderPrompt.moveSets ?? [];
              mutateLatest((current) => ({
                ...current,
                folders: [...current.folders, { id: fid, title }],
                sets: current.sets.map((x) => (moving.includes(x.id) ? { ...x, folderId: fid } : x)),
              }));
            }
            else if (folderPrompt.action === "rename")
              mutate({
                ...w,
                folders: w.folders.map((f) =>
                  f.id === folderPrompt.id ? { ...f, title } : f,
                ),
              });
            else {
              const fid = id();
              const copies = w.sets
                .filter((s) => s.folderId === folderPrompt.id)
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
            setFolderPrompt(null);
          }}
        />
      )}
      {restore && (
        <Modal
          title="Review validated backup"
          close={() => {
            sRestore(null);
            sRestoreSettings(false);
          }}
        >
          <p>
            {restore.workspace.sets.length} sets ·{" "}
            {restore.workspace.sets.reduce((n, s) => n + s.cards.length, 0)}{" "}
            cards · {restore.workspace.sessions.length} sessions ·{" "}
            {restore.workspace.sources.length} sources ·{" "}
            {restore.workspace.notes.length} notes · {restore.blobs.size} media
            files
          </p>
          {restore.missing.length > 0 && (
            <p className="warning">
              {restore.missing.length} media files were already missing when
              this backup was made. Their cards and sources restore without
              them.
            </p>
          )}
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
            onClick={async () => {
              try {
                const incoming =
                  storageMode() === "v1"
                    ? await inlineMedia(restore.workspace, restore.blobs)
                    : restore.workspace;
                const next = merge(w, incoming, {
                  settings: restoreSettings,
                });
                // Media first: it is content-addressed, so an interrupted restore leaves only unused files.
                if (storageMode() === "v2") await putBlobs(restore.blobs);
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
