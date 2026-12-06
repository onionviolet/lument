import { decideReadingImport, setReadingDone, type OpenSource } from "./reading-intake";
import { requestProfileEdit } from "./ExamProfiles";
import { readQuizHubSetup, writeQuizHubSetup } from "./quiz-hub-setup";
import { ReadingReview } from "./ReadingReview";
import type { SavedStudyFile } from "./study-files";
import { dismissFolderFile, knownFileNames, newFolderFiles, type FolderEntry } from "./folder-notice";
import type { FolderImport } from "./StudyFiles";
import { PanelResize, usePanelWidth } from "./PanelResize";
import { addStarredSet } from "./starred-set";
import type { StarredEntry } from "./starred-cards";
import { readPdfResume, writePdfResume } from "./pdf-resume";
import Tooltips from "./Tooltip";
import { Capture } from "./Capture";
import { CommandPalette } from "./CommandPalette";
import {
  readNavigation,
  writeNavigation,
  unlinkNoteFromCourse,
  type Navigation,
} from "./course-workspace";
import { activeTest, startRun, type QuestionSource } from "./assessment";
import { buildDueQuestions } from "./weak-spots";
import { originsOf } from "./emt";
import { version as appVersion } from "../package.json";
import { defaultPalette, type Page } from "./model";
import { routes, verbs, verbOf, hubTabOf, parseHash, toHash, isNewPlace, isPage, type Verb } from "./routes";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Settings,
  Search,
  Sun,
  Moon,
  Check,
  Archive,
  Menu,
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
import { backupJob, canDownloadBackupInstead, downloadBackupInstead, downloadCompleteBackup } from "./backup-now";
import { ExportStatus, useExportBusy } from "./ExportStatus";
import { quizInProgress } from "./quiz-chrome";
import { useClock } from "./useCountdown";
import { useAutoBackup } from "./AutoBackup";
import { createSession, lockedSetTest, studyableCard } from "./engine";
import { useWorkspace } from "./useWorkspace";
import { useAgentRequests } from "./useAgentRequests";
import { askConfirm, ConfirmHost } from "./confirm";
import { placeSets } from "./SetLibrary";
import { TRASH_DAYS, trashSets } from "./trash";
import { TrashPage } from "./TrashPage";
import { useContextMenu } from "./organize";
import { workspaceStats, noStats } from "./stats";
import type { ReaderState } from "./FolderReader";
import { StudySetup } from "./StudySetup";
import {
  StudyDecks, SetPage, Editor, Study, FolderReader, Sources, CourseHome, Courses,
  QuizHub, Assessments, AIWorkspace, ActivityPage, SettingsPage, preloadPage,
} from "./pages";
import { Modal, Empty, TextEntry } from "./ui-core";
import Today from "./TodayPage";
import { Sidebar } from "./Sidebar";
import { SetsPage } from "./SetsPage";
import { SearchResults } from "./SearchResults";
import { LocationBar } from "./LocationBar";
import { CourseGuide, StudyGuides, hasCourseGuide } from "./StudyGuides";
import { courseIndex } from "./course-index";
import { copySet, filterSets, searchWorkspace } from "./set-library-data";
import { readSetMode, writeSetMode, dueCountIn, dueReviewSession } from "./study-mode";

const StudyFiles = lazy(() => import("./StudyFiles").then((module) => ({ default: module.StudyFiles })));
const SavedStudyFileView = lazy(() => import("./StudyFiles").then((module) => ({ default: module.SavedStudyFileView })));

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
  const [, setBackupTick] = useState(0); // re-render the save bar after a backup is recorded
  const [readerFocus, setReaderFocus] = useState(false);
  const [navigation, setNavigation] = useState(readNavigation);
  // Names and times of files in each course's linked folder. Never contents.
  const [folderScans, setFolderScans] = useState<Record<string, FolderEntry[]>>({});
  const [folderImport, setFolderImport] = useState<FolderImport | undefined>();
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
  const [studyFileId, setStudyFileId] = useState<string | undefined>();
  const [studyFileRevisionId, setStudyFileRevisionId] = useState<string | undefined>();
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
      selected: ["set", "editor", "setup", "study"].includes(page) ? selected : undefined,
      sourceId,
      studyFileId: page === "sources" ? studyFileId : undefined,
      studyFileRevisionId: page === "sources" && studyFileId ? studyFileRevisionId : undefined,
      sourceRevision,
      assignmentId,
      sourcePage,
      courseId,
      sessionId: page === "study" ? sessionId : undefined,
      quizRunId: ["quiz", "sources", "courses", "questions"].includes(page) ? quizRunId : undefined,
      quizItemId: ["quiz", "sources", "courses", "questions"].includes(page) ? quizItemId : undefined,
      quizOrigin: (page === "sources" || page === "quiz") && quizRunId ? quizOrigin : undefined,
      noteId,
      mode,
      guideId: page === "guides" || page === "courses" ? guideId : undefined,
      guideBlock: (page === "guides" || page === "courses") && guideId ? guideBlock : undefined,
    };
  }
  function restorePosition(n?: Navigation) {
    if (!n) return;
    sp(n.page as Page);
    ss(n.selected || "");
    sSource(n.sourceId);
    setStudyFileId(n.studyFileId);
    setStudyFileRevisionId(n.studyFileRevisionId);
    sCourse(n.courseId);
    setSourceRevision(n.sourceRevision);
    setAssignmentId(n.assignmentId);
    setSourcePage(n.sourcePage);
    sSession(n.sessionId || "");
    setQuizRunId(n.quizRunId);
    setQuizItemId(n.quizItemId);
    setQuizOrigin(n.quizOrigin);
    setNoteId(n.noteId);
    setGuideId(n.guideId);
    setGuideBlock(n.guideBlock);
    if (n.mode) sm(n.mode);
  }
  function resumeLockedTest(state: Workspace) {
    const quiz = activeTest(state);
    if (quiz) {
      restorePosition({ page: "quiz", quizRunId: quiz.id });
      return true;
    }
    const session = state.sessions.find(lockedSetTest);
    if (!session) return false;
    restorePosition({ page: "study", sessionId: session.id, selected: session.setIds[0], mode: session.mode });
    return true;
  }
  const [quizRunId, setQuizRunId] = useState<string>();
  const [guideId, setGuideId] = useState<string>();
  const [guideBlock, setGuideBlock] = useState<string>();
  const [quizItemId, setQuizItemId] = useState<string>();
  const [quizOrigin, setQuizOrigin] = useState<Navigation["quizOrigin"]>();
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
    if (!resumeLockedTest(state)) {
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
    studyFileId,
    studyFileRevisionId,
    sourceRevision,
    sourcePage,
    courseId,
    sessionId,
    quizRunId,
    quizItemId,
    quizOrigin,
    assignmentId,
    noteId,
    mode,
    navigation,
  ]);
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
      const guide = w.guides?.find((g) => g.id === n.guideId);
      if (!guide || (n.page === "courses" && guide.courseId !== n.courseId)) n.guideId = n.guideBlock = undefined;
      if (n.studyFileId && !w.studyFiles?.some((file) => file.id === n.studyFileId)) n.studyFileId = undefined;
      const quiz = w.assessmentRuns?.find((run) => run.id === n.quizRunId);
      if (!quiz) n.quizRunId = n.quizItemId = undefined;
      else if (!quiz.items.some((item) => item.id === n.quizItemId)) n.quizItemId = undefined;
      if (n.sessionId && !w.sessions.some((x) => x.id === n.sessionId)) n.sessionId = undefined;
      if (n.selected && !w.sets.some((x) => x.id === n.selected)) n.selected = undefined;
      if (["set", "editor", "setup"].includes(n.page) && !n.selected) n.page = "sets";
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
      const previous = lastPlace.current;
      if (parseHash(location.hash).kind === "position" && isNewPlace(previous, current)) {
        const returnToQuiz = current.page === "sources" && (previous?.page === "quiz" || previous?.page === "courses" || previous?.page === "questions") &&
          current.quizRunId === previous.quizRunId ? current.quizRunId : undefined;
        history.pushState(returnToQuiz ? { returnToQuiz } : null, "", hash);
      } else history.replaceState(history.state, "", hash);
    }
    lastHash.current = hash;
    lastPlace.current = current;
  }, [w, hashReady, page, selected, sourceId, studyFileId, studyFileRevisionId, sourceRevision, sourcePage, assignmentId, courseId, sessionId, quizRunId, quizItemId, quizOrigin, noteId, mode, guideId, guideBlock]);
  useEffect(() => window.lumenDesktop?.reader?.onOpen(() => setReaderRequest((request) => request + 1)), []);
  useEffect(() => window.lumenDesktop?.reader?.onError(sNotice), []);
  const folderMenu = useContextMenu();
  useAgentRequests(
    w,
    external,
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
      if (readerRequest || !courseId || navigation.lessonFolders?.[courseId] !== state.folder) {
        sCourse(undefined);
      }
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
  const backupBusy = useExportBusy(backupJob);
  useAutoBackup(w, notify);
  const openSetTest = w?.sessions.find(lockedSetTest);
  const go = (p: Page) => {
    const quizTest = w && activeTest(w);
    if (quizTest && !routes[p].duringTest) {
      sNotice(
        "Submit the active test before opening sources, editing or tutoring.",
      );
      setQuizRunId(quizTest.id);
      setQuizItemId(undefined);
      sp("quiz");
      sMenu(false);
      return;
    }
    if (openSetTest && p !== "study") {
      sNotice("Submit the set test, or choose Leave test, before moving on.");
      sMenu(false);
      return;
    }
    setQuizRunId(p === "quiz" ? quizTest?.id : undefined);
    setQuizOrigin(undefined);
    if (p !== "courses") {
      setGuideId(undefined);
      setGuideBlock(undefined);
    }
    setQuizItemId(undefined);
    setStudyFileId(undefined);
    setStudyFileRevisionId(undefined);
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
  function markReading(course: string, assignment: string, done: boolean) {
    if (allowed()) mutateLatest((current) => setReadingDone(current, course, assignment, done));
  }
  const openSource: OpenSource = (source, revision, page, reading) => {
    if (!allowed()) return;
    setStudyFileId(undefined);
    setStudyFileRevisionId(undefined);
    setNoteId(undefined);
    setAssignmentId(reading?.assignmentId);
    if (reading) sCourse(reading.courseId);
    sSource(source);
    setSourceRevision(revision);
    setSourcePage(page);
    go("sources");
  };
  function openStudyFile(file: SavedStudyFile) {
    if (!allowed()) return;
    go("sources");
    setStudyFileId(file.id);
    setStudyFileRevisionId(undefined);
    sCourse(file.courseId);
    sSource(undefined);
    setSourceRevision(undefined);
    setSourcePage(undefined);
    setNoteId(undefined);
    setAssignmentId(undefined);
  }
  function openQuizRun(runId?: string, itemId?: string, origin?: "stats") {
    if (!w || w.sessions.some(lockedSetTest)) return;
    sCourse(undefined);
    go("quiz");
    setQuizRunId(activeTest(w)?.id ?? runId);
    setQuizItemId(itemId);
    setQuizOrigin(origin);
  }
  function readQuizCitation(runId: string, itemId: string) {
    if (!allowed() || !w) return;
    const source = w.assessmentRuns?.find((run) => run.id === runId)?.items.find((item) => item.id === itemId)?.source;
    if (!source) {
      sNotice("This question is unavailable in the saved run.");
      return;
    }
    if (!w.sources.some((entry) => entry.id === source.id && entry.revisions.some((r) => r.id === source.revision))) {
      sNotice("This saved source revision is unavailable.");
      return;
    }
    if (quizRunId === runId && ["quiz", "courses", "questions"].includes(page)) {
      // Browser Back should restore the feedback focus as well as the run.
      const previous = { ...position(), quizItemId: itemId };
      const hash = toHash(previous);
      history.replaceState(history.state, "", hash);
      lastHash.current = hash;
      lastPlace.current = previous;
    }
    openSource(source.id, source.revision, source.page);
    if (page === "quiz") sCourse(undefined);
    setQuizOrigin(page === "courses" || page === "questions" ? page : quizOrigin);
    setQuizRunId(runId);
    setQuizItemId(itemId);
  }
  function setCourseLessonFolder(courseId: string, folder: string) {
    if (!allowed()) return;
    setNavigation((n) => {
      const lessonFolders = { ...n.lessonFolders };
      const folderNotice = { ...n.folderNotice };
      if (folder) {
        lessonFolders[courseId] = folder;
        // A newly linked folder starts watching now, so older files never show as new.
        if (n.lessonFolders?.[courseId] !== folder) folderNotice[courseId] = { since: Date.now(), dismissed: [] };
      } else {
        delete lessonFolders[courseId];
        delete folderNotice[courseId];
      }
      return { ...n, lessonFolders, folderNotice };
    });
  }
  // Detection only: ask for names and times of the linked folders. Nothing is read.
  const linkedFolders = JSON.stringify(navigation.lessonFolders ?? {});
  useEffect(() => {
    const scan = window.lumenDesktop?.reader?.scan;
    const folders = navigation.lessonFolders ?? {};
    if (!scan || !w || !Object.keys(folders).length) { setFolderScans({}); return; }
    // A folder linked before this feature started watching when first seen.
    setNavigation((n) => {
      const missing = Object.keys(folders).filter((id) => !n.folderNotice?.[id]);
      if (!missing.length) return n;
      const folderNotice = { ...n.folderNotice };
      for (const id of missing) folderNotice[id] = { since: Date.now(), dismissed: [] };
      return { ...n, folderNotice };
    });
    let active = true;
    const run = () => void Promise.all(Object.entries(folders).map(async ([id, folder]) =>
      [id, await scan(folder).catch(() => [] as FolderEntry[])] as const))
      .then((rows) => { if (active) setFolderScans(Object.fromEntries(rows)); });
    run();
    window.addEventListener("focus", run);
    return () => { active = false; window.removeEventListener("focus", run); };
  }, [!!w, linkedFolders]);
  const folderNotices = useMemo(() => {
    if (!w) return {};
    const known = knownFileNames(w);
    return Object.fromEntries(Object.entries(folderScans)
      .filter(([id]) => navigation.lessonFolders?.[id] && w.courses.some((course) => course.id === id))
      .map(([id, entries]) => [id, newFolderFiles(entries, known, navigation.folderNotice?.[id])] as const)
      .filter(([, files]) => files.length));
  }, [w?.studyFiles, w?.studyFileProposals, w?.sources, w?.courses, folderScans, navigation.folderNotice, navigation.lessonFolders]);
  function dismissFolderNotice(courseId: string, name: string) {
    setNavigation((n) => {
      const notice = n.folderNotice?.[courseId];
      return notice ? { ...n, folderNotice: { ...n.folderNotice, [courseId]: dismissFolderFile(notice, name) } } : n;
    });
  }
  function importFolderFile(courseId: string, name: string) {
    const folder = navigation.lessonFolders?.[courseId];
    if (!allowed() || !folder) return;
    setFolderImport({ folder, name });
    sCourse(courseId);
    sSource(undefined);
    setSourceRevision(undefined);
    setSourcePage(undefined);
    setNoteId(undefined);
    setStudyFileId(undefined);
    setStudyFileRevisionId(undefined);
    go("sources");
  }
  async function openCourseLessons(courseId: string, folder: string) {
    if (!allowed()) return;
    const reader = window.lumenDesktop?.reader;
    if (!reader) return;
    try {
      const state = folder === readerState.folder ? readerState : await reader.switchFolder?.(folder);
      if (!state) {
        sNotice("Open Lesson reader and select this folder first.");
        return;
      }
      setReaderState(state);
      setReaderFocus(false);
      sCourse(courseId);
      go("reader");
    } catch (error) {
      sNotice(String(error));
    }
  }
  function setCourseSet(courseId: string, setId: string, linked: boolean) {
    if (!allowed()) return;
    mutateLatest((current) => ({
      ...current,
      courses: current.courses.map((course) => {
        if (course.id !== courseId) return course;
        const existing = course.studySetIds ?? [];
        if (linked && current.sets.some((set) => set.id === setId && !set.archived) && !existing.includes(setId)) {
          return { ...course, studySetIds: [...existing, setId] };
        }
        if (!linked && existing.includes(setId)) {
          return { ...course, studySetIds: existing.filter((id) => id !== setId) };
        }
        return course;
      }),
    }));
  }
  function openCourseTab(course: Course, tab: string) {
    if (!allowed()) return;
    sCourse(course.id);
    if (tab !== "Guide") {
      setGuideId(undefined);
      setGuideBlock(undefined);
    }
    setNavigation((n) => ({
      ...n,
      tabs: { ...n.tabs, [course.id]: tab },
    }));
    go("courses");
  }
  // A guide moved to another course (or undone back) follows its course instead of staying on the old tab.
  useEffect(() => {
    if (!w || page !== "courses" || !guideId) return;
    const g = w.guides?.find((x) => x.id === guideId);
    if (g && g.courseId !== courseId) openGuideAt(g, guideBlock);
  }, [w?.guides, page, guideId, courseId]);
  // A study guide that belongs to a course opens as that course's Guide tab.
  function openCourseGuide(guide: { id: string; courseId?: string }, block?: string) {
    if (!allowed() || !guide.courseId) return;
    sCourse(guide.courseId);
    setGuideId(guide.id);
    setGuideBlock(block);
    setNavigation((n) => ({ ...n, tabs: { ...n.tabs, [guide.courseId!]: "Guide" } }));
    go("courses");
  }
  // A guide opens as its course's Guide tab, or on the Study guides page when it has no course.
  // go() clears the open guide when leaving a course, so the guide is set after it.
  function openGuideAt(guide: { id: string; courseId?: string }, block?: string) {
    if (!allowed()) return;
    if (guide.courseId && w?.courses.some((c) => c.id === guide.courseId)) return openCourseGuide(guide, block);
    go("guides");
    setGuideId(guide.id);
    setGuideBlock(block);
  }
  function openArtifactById(artifactId: string) {
    sq("");
    setAISeed([]);
    setAIChapter(""); setAIObjective(""); setAIBatch(""); setAIFormat("both"); setAITarget("course");
    setAIArtifact(artifactId);
    go("ai");
  }
  function openCollectionById(id: string) {
    if (!allowed()) return;
    sq("");
    setCollectionId(id);
    setQuestionSeed(undefined);
    go("questions");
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
  }
  function setup(m: Mode, setId = selected) {
    if (!allowed()) return;
    const set = w?.sets.find((entry) => entry.id === setId);
    if (!set) return;
    ss(setId);
    if (!set.cards.some(studyableCard)) {
      go("editor");
      return;
    }
    sm(m);
    go("setup");
  }
  function resumeStudy(s: Session) {
    if (!allowed() && s.id !== openSetTest?.id) return;
    ss(s.setIds[0] || "");
    sSession(s.id);
    sm(s.mode);
    go("study");
  }
  function start(s: Session) {
    if (!w || !allowed() || !s.questions.length) return;
    if (s.setIds.length === 1 && !s.reviewFrom) writeSetMode(s.setIds[0], s.mode);
    mutate({ ...w, sessions: [...w.sessions, s] });
    resumeStudy(s);
  }
  function startReview(from: "home" | "stats", setId?: string) {
    if (!w || !allowed()) return;
    const next = dueReviewSession(w, setId ? [setId] : undefined);
    const saved = [...w.sessions].reverse().find((s) =>
      !s.done && s.questions.length && s.options.filter === "due" && s.reviewFrom &&
      (setId ? s.setIds.length === 1 && s.setIds[0] === setId :
        s.setIds.length > 1 || next?.setIds.length === 1 && s.setIds[0] === next.setIds[0]));
    if (saved) resumeStudy(saved);
    else if (next) start({ ...next, reviewFrom: from });
    else sNotice("There are no cards due to review.");
  }
  function startQuestionReview() {
    if (!w || !allowed()) return;
    const saved = w.assessmentRuns?.find((run) => run.submitted === undefined && run.mode === "practice" && run.collectionId === "quiz:due");
    if (saved) { openQuizRun(saved.id); return; }
    const built = buildDueQuestions(w);
    if (!built.items.length) { sNotice("There are no questions due to review."); return; }
    const items = built.items.map((p) => p.q);
    const next = startRun(w, { id: "quiz:due", title: "Due review", items, updated: Date.now() }, "practice", items, 0, Date.now(), { origins: originsOf(built.items), profile: built.profile });
    mutate(next);
    openQuizRun(next.assessmentRuns!.at(-1)!.id);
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
  // SetPage and search use this only for favorite/archive toggles. Keep cards
  // from the latest state if a background append arrived since their render.
  function updateSet(s: SetData) {
    mutateLatest((current) => ({ ...current, sets: current.sets.map((x) => x.id === s.id ? { ...x, favorite: s.favorite, archived: s.archived } : x) }), false);
  }
  function duplicate(s: SetData) {
    if (!w) return;
    const copy = copySet(s);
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
    if (!main) return;
    const active = document.activeElement;
    if (!active || !main.contains(active)) {
      main.focus({ preventScroll: true });
      return;
    }
    // The control that opened the page can be swapped out after this render,
    // which would drop focus to <body>; catch that and land on the page instead.
    const lost = (event: Event) => {
      if ((event as FocusEvent).relatedTarget) return;
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) main.focus({ preventScroll: true });
      });
    };
    active.addEventListener("focusout", lost, { once: true });
    return () => active.removeEventListener("focusout", lost);
  }, [page]);
  const showsStats = page === "stats" || page === "settings";
  const statsNow = useClock(30000, showsStats || page === "home");
  const stats = useMemo(
    () => (w && showsStats ? workspaceStats(w, statsNow) : null),
    [page, showsStats, statsNow, w?.sessions, w?.sets, w?.reviews],
  );
  // A set opened from outside its course still names the course it belongs to.
  const setPage = ["set", "editor", "setup", "study"].includes(page);
  const derivedCourse = useMemo(
    () => (w && !courseId && setPage && selected ? courseIndex(w).ofSet.get(selected) : undefined),
    [courseId, setPage, selected, w?.courses, w?.sets, w?.sources, w?.notes],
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
  const sets = filterSets(w, scope, query, sort);
  // Plain call: App returns early above, so a hook here would change the hook order.
  const matches = query.trim() && !activeTest(w) && !openSetTest ? searchWorkspace(w, query) : null;
  const folderItems = (f: Folder) => [
    { label: "Open", action: () => { sScope(f.id); go("sets"); } },
    { label: "Rename…", action: () => setFolderPrompt({ action: "rename", id: f.id, initial: f.title }) },
    { label: "Duplicate…", action: () => setFolderPrompt({ action: "duplicate", id: f.id, initial: f.title + " (copy)" }) },
    { label: "Archive", action: () => archiveFolder(f.id, true) },
    { label: "Delete folder…", danger: true, action: () => void deleteFolder(f.id) },
  ];
  // One highlight at a time: an open course owns it (in the course list);
  // otherwise the verb whose group holds the current page.
  const inCourse = !!courseId && !!w?.courses.some((c) => c.id === courseId);
  const locationCourse = (inCourse ? w.courses.find((c) => c.id === courseId) : undefined) ?? derivedCourse;
  const locationItem = setPage ? w.sets.find((s) => s.id === selected)?.title
    : page === "sources" && sourceId ? w.sources.find((s) => s.id === sourceId)?.title : undefined;
  const activeVerb = inCourse ? undefined : verbOf(page);
  const hubOf = activeVerb?.tabs?.includes(hubTabOf(page)) ? activeVerb : undefined;
  const reachable = (p: Page) => !routes[p].desktopOnly || !!window.lumenDesktop?.reader;
  function openPage(p: Page) {
    if (!allowed() && !routes[p].duringTest) {
      go(p);
      return;
    }
    sCourse(undefined);
    setNoteId(undefined);
    if (p === "sets") sScope("all");
    if (p === "sources") { sSource(undefined); setStudyFileId(undefined); setStudyFileRevisionId(undefined); }
    if (p === "ai") {
      assist();
      return;
    }
    go(p);
  }
  function verbTarget(v: Verb) {
    if (!v.tabs) return v.pages[0];
    const tabs = v.tabs.filter(reachable);
    const remembered = hubTabs[v.id];
    const target = !allowed()
      ? tabs.find((p) => routes[p].duringTest) ?? tabs[0]
      : remembered && tabs.includes(remembered) ? remembered : tabs[0];
    return target;
  }
  function openVerb(v: Verb) {
    openPage(verbTarget(v));
  }
  function warmIntent(event: React.PointerEvent<HTMLElement> | React.FocusEvent<HTMLElement>) {
    const control = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-warm-page],[data-warm-verb]") : null;
    if (!control || (control instanceof HTMLButtonElement && control.disabled)) return;
    const verb = verbs.find((v) => v.id === control.dataset.warmVerb);
    const target = verb ? verbTarget(verb) : control.dataset.warmPage;
    if (!isPage(target) || !reachable(target) || (!allowed() && !routes[target].duringTest)) return;
    void preloadPage(target, control.dataset.warmCourse).catch(() => {});
  }
  const backup = backupStatus(w);
  const rail = !!navigation.collapsed;
  return (
    <div className="app-shell" onPointerOverCapture={warmIntent} onFocusCapture={warmIntent} style={{ "--sidebar-width": `${sidebarWidth.width}px` } as React.CSSProperties} data-reading-focus={page === "reader" && readerFocus && !matches && !!readerState.last || undefined} data-rail={rail || undefined}>
      <Tooltips />
      <ConfirmHost />
      {folderMenu.element}
      <a className="skip-link" href="#main-content" onClick={event => {
        event.preventDefault();
        document.getElementById("main-content")?.focus();
      }}>
        Skip to learning content
      </a>
      <Sidebar
        w={w}
        page={page}
        open={menu}
        rail={rail}
        enabled={allowed()}
        navigation={navigation}
        setNavigation={setNavigation}
        courseId={courseId}
        inCourse={inCourse}
        activeVerb={activeVerb}
        backup={backup}
        folderMenu={folderMenu}
        folderItems={folderItems}
        go={go}
        openPage={openPage}
        openVerb={openVerb}
        openCourse={openCourse}
        setCourseExpanded={setCourseExpanded}
        openCourseTab={openCourseTab}
        toggleCoursePin={toggleCoursePin}
        renameCourse={(course) => setCourseRename({ id: course.id, title: course.title })}
        deleteCourse={deleteCourse}
        newFolder={() => setFolderPrompt({ action: "new" })}
        openFolder={(folderId) => {
          sScope(folderId);
          go("sets");
        }}
        search={() => setPalette(true)}
        capture={() => beginCapture()}
      />
      <PanelResize panel={sidebarWidth} label="Resize navigation panel" controls="workspace-sidebar" side="left" className="sidebar-resize" />
      <div className="main-shell">
        <header className="app-header">
          <button
            className="mobile-menu quiet"
            aria-label="Toggle navigation"
            aria-controls="workspace-sidebar"
            aria-expanded={menu}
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
              className="quiet palette-button"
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
          {allowed() && backupStatus(w).stale && (
            <button
              className="quiet small"
              aria-disabled={backupBusy}
              onClick={async () => {
                if (backupBusy) return;
                await downloadCompleteBackup(w);
                setBackupTick((n) => n + 1);
              }}
            >
              {backupStatus(w).label}. Back up
            </button>
          )}
          {page !== "settings" && (
            <ExportStatus
              job={backupJob}
              label="backup"
              cancellable
              onRetry={async () => {
                await downloadCompleteBackup(w);
                setBackupTick((n) => n + 1);
              }}
              onDownloadInstead={() => downloadBackupInstead(() => setBackupTick((n) => n + 1))}
              canDownloadInstead={canDownloadBackupInstead}
            />
          )}
          {undo && allowed() && (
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
            {undo && allowed() && /^Deleted /.test(notice) && (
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
        {locationCourse && (
          <LocationBar
            course={locationCourse}
            page={page}
            tab={courseId ? navigation.tabs[courseId] : undefined}
            item={locationItem}
            hasGuide={hasCourseGuide(w, locationCourse.id)}
            enabled={allowed()}
            openTab={openCourseTab}
          />
        )}
        {window.lumenDesktop && (
          <div className="desktop-profile-note">
            Desktop workspace · separate from browser data. Use Settings &
            backup to transfer your work.
          </div>
        )}
        <main id="main-content" tabIndex={-1}>
          {hubOf && !matches && !quizInProgress(w, page, activeTest(w)?.id ?? quizRunId) && (
            <div className="hub-tabs" role="group" aria-label={`${hubOf.label} sections`}>
              {hubOf.tabs!.filter(reachable).map((p) => (
                <button
                  key={p}
                  data-warm-page={p}
                  aria-pressed={hubTabOf(page) === p}
                  className={hubTabOf(page) === p ? "active" : ""}
                  onClick={() => openPage(p)}
                >
                  {routes[p].label}
                </button>
              ))}
            </div>
          )}
          {(page === "sets" || page === "decks") && !matches && (
            <div className="group-by" role="group" aria-label="Group cards by">
              <span className="muted small">Group by</span>
              <button className="quiet small" aria-pressed={page === "sets"} onClick={() => openPage("sets")}>Set</button>
              <button className="quiet small" aria-pressed={page === "decks"} onClick={() => openPage("decks")}>Grouped decks</button>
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
            <SearchResults
              w={w}
              query={query}
              matches={matches}
              clear={() => sq("")}
              openSet={openSet}
              favoriteSet={(s) => updateSet({ ...s, favorite: !s.favorite })}
              studySet={(s) => setup(readSetMode(s.id), s.id)}
              openSource={openSource}
              openNote={openNote}
              openArtifact={openArtifactById}
              openCourse={openCourse}
              openQuestion={(m) => openCollectionById(m.collection.id)}
              openGuide={(m) => {
                if (!allowed()) return;
                sq("");
                openGuideAt(m.guide, m.blockId);
              }}
            />
          ) : page === "home" ? (
            <Today w={w} now={statsNow} read={openSource} openNote={openNote} enabled={allowed()}
              openSchedule={(course) => openCourseTab(course, "Readings")}
              markRead={markReading}
              resumeStudy={resumeStudy} resumeQuiz={openQuizRun}
              review={(setId) => startReview("home", setId)}
              reviewQuestions={startQuestionReview}
              browse={() => openPage("sets")} add={() => beginCapture()} openGuide={openGuideAt}
              folderNotices={w.courses.filter((c) => folderNotices[c.id]).map((course) => ({ course, count: folderNotices[course.id].length }))}
              openFolderCourse={(course) => openCourse(course.id)}
              rehearse={(profileId) => {
                if (!allowed()) return;
                writeQuizHubSetup({ ...readQuizHubSetup(w), target: profileId, tab: "start" });
                go("quiz");
              }}
              editProfile={(profileId) => {
                if (!allowed()) return;
                writeQuizHubSetup({ ...readQuizHubSetup(w), target: profileId, tab: "start" });
                requestProfileEdit(profileId);
                go("quiz");
              }} />
          ) : page === "decks" ? (
            <StudyDecks w={w} change={record} start={start}
              resumeSession={(id) => {
                const session = w.sessions.find((s) => s.id === id);
                if (session) resumeStudy(session);
              }}
              openSource={openSource} readCitation={readQuizCitation}
              openCourse={openCourse} manage={() => openPage("questions")} add={() => beginCapture()} />
          ) : page === "sets" ? (
            <SetsPage
              w={w}
              sets={sets}
              scope={scope}
              setScope={sScope}
              sort={sort}
              setSort={sSort}
              enabled={allowed()}
              create={create}
              duplicateFolder={(folderId, initial) => setFolderPrompt({ action: "duplicate", id: folderId, initial })}
              archiveFolder={archiveFolder}
              deleteFolder={(folderId) => void deleteFolder(folderId)}
              actions={{
                open: openSet,
                study: (s) => setup(readSetMode(s.id), s.id),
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
          ) : page === "set" && set ? (
            <SetPage
              set={set}
              w={w}
              unfinished={unfinished}
              setup={setup}
              go={go}
              resumeStudy={resumeStudy}
              updateSet={updateSet}
              duplicate={duplicate}
              deleteSet={deleteSet}
              notify={notify}
            />
          ) : page === "editor" && set ? (
            <Editor
              set={set}
              w={w}
              updateLatest={(setId, fn, separateUndo = false) =>
                mutateLatest((current) => ({
                  ...current,
                  sets: current.sets.map((x) => (x.id === setId ? fn(x) : x)),
                }), separateUndo)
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
              key={session.id}
              s={session}
              backLabel={session.reviewFrom === "home" ? "Today" : session.reviewFrom === "stats" ? "Progress" : "set"}
              w={w}
              change={changeSession}
              abandon={() => abandonSetTest(session)}
              back={() => {
                if (session.reviewFrom) {
                  openPage(session.reviewFrom);
                  return;
                }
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
                if (s.questions.length) start({ ...s, reviewFrom: session.reviewFrom });
                else
                  notify(
                    "The original cards are unavailable. Restore them or create a new set.",
                  );
              }}
              reviewDue={() => {
                const next = dueReviewSession(w, session.setIds);
                if (next) start({ ...next, reviewFrom: session.reviewFrom });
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
              change={(state) => {
                if (courseId && navigation.lessonFolders?.[courseId] !== state.folder) sCourse(undefined);
                setReaderState(state);
              }}
              focused={readerFocus}
              toggleFocus={() => setReaderFocus((focused) => !focused)}
              starredSet={{ add: addStarred, open: openSet }}
            />
          ) : page === "sources" ? (
            <>
            {studyFileId && w.studyFiles?.find((file) => file.id === studyFileId) ? (
              <SavedStudyFileView
                key={[studyFileId, studyFileRevisionId].join("/")}
                file={w.studyFiles.find((file) => file.id === studyFileId)!}
                w={w}
                initialRevision={studyFileRevisionId}
                read={openSource}
                close={() => setStudyFileId(undefined)}
                change={mutateLatest}
                openSet={openSet}
              />
            ) : <>
            {!sourceId && !noteId && <StudyFiles key={courseId ?? ""} w={w} initialCourseId={courseId} change={external} open={openStudyFile} read={openSource} folderImport={folderImport} folderImportDone={() => setFolderImport(undefined)} />}
            <ReadingReview drafts={w.readingImports ?? []} courses={w.courses} decide={(id, accept) => {
              if (!allowed()) return;
              external((current) => decideReadingImport(current, id, accept));
            }} />
            <Sources
              quizCitation={w.assessmentRuns?.find((run) => run.id === quizRunId)?.items.find((item) => item.id === quizItemId)?.source}
              activeCourseId={courseId}
              onMarkReading={markReading}
              onReturnToQuiz={quizRunId && w.assessmentRuns?.some((run) => run.id === quizRunId)
                ? () => {
                    if (history.state?.returnToQuiz === quizRunId) history.back();
                    else if (quizOrigin === "stats") openQuizRun(quizRunId, quizItemId, "stats");
                    else if (quizOrigin && (quizOrigin === "questions" || w.courses.some(course => course.id === courseId)) && allowed()) {
                      restorePosition({ page: quizOrigin, courseId, quizRunId, quizItemId });
                    } else openQuizRun(quizRunId, quizItemId);
                  } : undefined}
              onReadingSchedule={courseId ? () => {
                const course = w.courses.find((entry) => entry.id === courseId);
                if (course) openCourseTab(course, "Readings");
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
                setCollectionId("");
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
            </>}
            </>
          ) : page === "courses" ? (
            courseId && w.courses.find((c) => c.id === courseId) ? (
              <CourseHome
                key={courseId}
                w={w}
                course={w.courses.find((c) => c.id === courseId)!}
                tab={quizRunId ? "Quizzes" : guideId ? "Guide" : navigation.tabs[courseId] || "Overview"}
                guide={hasCourseGuide(w, courseId) ? (
                  <CourseGuide w={w} change={mutate} record={record} course={w.courses.find((c) => c.id === courseId)!}
                    guideId={guideId} block={guideBlock}
                    choose={(id) => { setGuideId(id); setGuideBlock(undefined); }} />
                ) : undefined}
                practiceRoute={{
                  runId: quizRunId,
                  reviewItemId: quizItemId,
                  onRunChange: (id) => {
                    setQuizRunId(id || undefined);
                    setQuizItemId(undefined);
                    setNavigation(n => n.tabs[courseId] === "Quizzes" ? n : {
                      ...n, tabs: { ...n.tabs, [courseId]: "Quizzes" },
                    });
                  },
                }}
                onTab={(tab) => {
                  if (tab !== "Guide") {
                    setGuideId(undefined);
                    setGuideBlock(undefined);
                  }
                  if (tab !== "Quizzes") {
                    setQuizRunId(undefined);
                    setQuizItemId(undefined);
                  }
                  setNavigation((n) => ({
                    ...n,
                    tabs: { ...n.tabs, [courseId]: tab },
                  }));
                }}
                pinned={navigation.pins.includes(courseId)}
                onPin={() => toggleCoursePin(w.courses.find((c) => c.id === courseId)!)}
                read={openSource}
                readCitation={readQuizCitation}
                note={openNote}
                capture={() => beginCapture()}
                addReading={() => beginCapture(true)}
                setStudySetLink={(id, linked) => setCourseSet(courseId, id, linked)}
                lessonFolder={window.lumenDesktop?.reader ? {
                  linked: navigation.lessonFolders?.[courseId] ?? "",
                  folders: [...new Set([
                    ...(readerState.folder ? [readerState.folder] : []),
                    ...(readerState.recent ?? []).map((entry) => entry.folder),
                  ])],
                  link: (folder) => setCourseLessonFolder(courseId, folder),
                  open: (folder) => void openCourseLessons(courseId, folder),
                  browse: () => openPage("reader"),
                } : undefined}
                folderNotice={folderNotices[courseId] && navigation.lessonFolders?.[courseId] ? {
                  folder: navigation.lessonFolders[courseId],
                  files: folderNotices[courseId],
                  importFile: (name) => importFolderFile(courseId, name),
                  dismiss: (name) => dismissFolderNotice(courseId, name),
                } : undefined}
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
                openSet={(s) => { ss(s.id); go("set"); }}
                resume={resumeStudy}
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
                studyFile={openStudyFile}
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
              readCitation={readQuizCitation}
              runId={activeTest(w)?.id ?? quizRunId ?? ""}
              reviewItemId={quizItemId}
              exitLabel={quizOrigin === "stats" ? "Back to Progress" : undefined}
              onRunChange={(id, itemId) => {
                if (!id && quizOrigin === "stats") go("stats");
                else openQuizRun(id || undefined, itemId, quizOrigin === "stats" ? "stats" : undefined);
              }}
              openQuestions={() => { setCollectionId(""); setQuestionSeed(undefined); go("questions"); }}
              openCourse={(id) => { openCourse(id); setNavigation((n) => ({ ...n, tabs: { ...n.tabs, [id]: "Quizzes" } })); }}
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
          ) : page === "guides" ? (
            <StudyGuides w={w} change={mutate} record={record} guideId={guideId} block={guideBlock}
              onOpen={(id) => { setGuideId(id || undefined); setGuideBlock(undefined); }}
              openInCourse={openCourseGuide} />
          ) : page === "questions" ? (
            <Assessments
              key={collectionId + (questionSeed ? `|${questionSeed.id}|${questionSeed.revision}|${questionSeed.excerpt}` : "")}
              initialCollectionId={collectionId}
              runId={quizRunId}
              reviewItemId={quizItemId}
              onRunChange={(id) => { setQuizRunId(id || undefined); setQuizItemId(undefined); }}
              w={w}
              change={record}
              organize={mutate}
              seed={questionSeed}
              openSource={openSource}
              readCitation={readQuizCitation}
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
              openQuizResult={(id) => openQuizRun(id, undefined, "stats")}
              allAttempts={allAttempts}
              checked={checked}
              correct={correct}
              known={known}
              due={due}
              reviews={reviews}
              activeCards={activeCards}
              resumeStudy={resumeStudy}
              go={go}
              review={allowed() ? () => startReview("stats") : undefined}
              openCard={(setId) => {
                if (!allowed()) return;
                ss(setId);
                go("editor");
              }}
              openSource={openSource}
              openGuide={openGuideAt}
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
          Lumen {appVersion}
          <span>Your work is saved on this device.</span>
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
          createSet={create}
          course={openCourse}
          set={(id) => openSet(w.sets.find((s) => s.id === id)!)}
          source={openSource}
          note={(id) => openNote(w.notes.find((n) => n.id === id)!)}
          questions={() => go("questions")}
          settings={() => go("settings")}
          page={openPage}
          rehearse={(profileId) => {
            if (!allowed()) return;
            writeQuizHubSetup({ ...readQuizHubSetup(w), target: profileId, tab: "start" });
            go("quiz");
          }}
          artifact={openArtifactById}
          collection={openCollectionById}
          guide={(id) => {
            const g = w.guides?.find((x) => x.id === id);
            if (g) openGuideAt(g);
          }}
        />
      )}
      {shortcuts && (
        <Modal title="Keyboard shortcuts" close={() => setShortcuts(false)}>
          <dl className="shortcut-list">
            {[
              ["⌘/Ctrl K", "Search courses, sets, sources, notes, artifacts, question collections and guides"],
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
                // Media first: it is content-addressed, so an interrupted restore leaves only unused files.
                if (storageMode() === "v2") await putBlobs(restore.blobs);
                mutateLatest((current) => merge(current, incoming, {
                  settings: restoreSettings,
                }));
                sRestore(null);
                sRestoreSettings(false);
                resumeLockedTest(incoming);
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
