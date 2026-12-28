// App is the hub: it owns all state and every handler.
// Which page shows: search this file for "const renderPage". It is one switch
// on `page` (the Page ids are in model.ts; routes.ts holds labels and URL hashes).
// The big page bodies (home, sources, courses, quiz, ai, stats) are in
// AppPages.tsx and receive what they use as props. Read the state, then
// `go()`, then `renderPage()`.
import { deviceId, keepPageView, keepView } from "./board/device";
import { sendReading } from "./board/send";
import { standing } from "./board/questions";
import { holdsQuit } from "./slow-jobs";
import { setReadingDone, type OpenSource } from "./reading-intake";
import { readQuizHubSetup, writeQuizHubSetup } from "./quiz-hub-setup";
import type { SavedStudyFile } from "./study-files";
import { dismissFolderFile, knownFileNames, newFolderFiles, type FolderEntry } from "./folder-notice";
import type { FolderImport } from "./StudyFiles";
import { PanelResize, usePanelWidth } from "./PanelResize";
import { addStarredSet, refreshStarredSet } from "./starred-set";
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
import { READS_ONLY } from "./owner";
import { keepablePage } from "./library-actions";
import { buildDueQuestions } from "./weak-spots";
import { arrive, close as closeTab, move as moveTab, prune, readTabs, scrolled, tabKey, TODAY, writeTabs, type Tabs } from "./frame/tabs";
import { courseOf, nameOf, pathTo, up, type Goal } from "./frame/places";
import { justJumped, settleAt } from "./frame/scroll";
import { keepLook, readLook, wear, type Look } from "./frame/look";
import { LookSwitch } from "./frame/LookSwitch";
import { TabStrip, StripEnd } from "./frame/TabStrip";
import { Rail, type Part } from "./frame/Rail";
import { SidePanel } from "./frame/SidePanel";
import { PathBar, type Beside } from "./frame/PathBar";
import "./frame/frame.css";
import { originsOf } from "./emt";
import { buildLearnerPractice, HOME_MIXED_COUNT, HOME_MIXED_ID } from "./quiz-practice";
import { typePracticeScope } from "./QuestionTypeExplorer";
import { fileLabel } from "./lesson-files";
import type { Page } from "./model";
import { routes, verbs, verbOf, hubTabOf, parseHash, toHash, isNewPlace, isPage, type Verb } from "./routes";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Check, CircleAlert, CloudUpload, LoaderCircle, Menu, PanelLeft, Plus, Search, Sparkles, Undo2 } from "lucide-react";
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
  id,
  defaults,
} from "./model";
import { restoreDestination } from "./demo";
import { download, merge } from "./storage";
import { getBlob, onRepairUnsaved, putBlobs, storageMode, storageNotice } from "./db";
import { exportBackup, inlineMedia, nameMissing, type ReadBackup } from "./backup";
import { backupStatus } from "./backup-reminder";
import { backupJob, canDownloadBackupInstead, downloadBackupInstead, downloadCompleteBackup, leftOut } from "./backup-now";
import { ExportStatus, useExportBusy } from "./ExportStatus";
import { quizInProgress } from "./quiz-chrome";
import { useClock } from "./useCountdown";
import { useAutoBackup } from "./AutoBackup";
import { createSession, lockedSetTest, studyableCard } from "./engine";
import { useWorkspace } from "./useWorkspace";
import { NoMoreTyping, ReadingOnly } from "./ReadingOnly";
import { useAgentRequests } from "./useAgentRequests";
import { askConfirm, ConfirmHost } from "./confirm";
import { placeSets } from "./SetLibrary";
import { TRASH_DAYS, trashSets } from "./trash";
import { TrashPage } from "./TrashPage";
import { useContextMenu } from "./organize";
import { workspaceStats, noStats } from "./stats";
import type { ReaderState } from "./FolderReader";
import { findReaderDrill, readerDrillPlace, saveReaderDrillPlace, type ReaderDrillPlace } from "./reader-drill";
import { StudySetup } from "./StudySetup";
import {
  StudyDecks, SetPage, Editor, Study, FolderReader,
  Assessments, BoardPage, FileStudyPage, SettingsPage, preloadPage,
} from "./pages";
import { Modal, Empty, TextEntry } from "./ui-core";
import { SetsPage } from "./SetsPage";
import { SearchResults } from "./SearchResults";
import { StudyGuides, hasCourseGuide } from "./StudyGuides";
import { courseTab, courseTabsFor } from "./course-tabs";
import { AINoticeDialog, aiNoticeSeen, markAINoticeSeen } from "./ai-notice";
import { HomePage, SourcesPage, CoursesPage, QuizPage, AIPage, StatsPage } from "./AppPages";
import { courseIndex } from "./course-index";
import { copySet, filterSets, searchWorkspace } from "./set-library-data";
import { readSetMode, startNow, untouched, writeSetMode, writeSetOptions, dueCountIn, dueReviewSession } from "./study-mode";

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
    restoring = useRef<object>(undefined),
    [restoreSettings, sRestoreSettings] = useState(false),
    [estimate, sEstimate] = useState(""),
    [persistent, sPersistent] = useState("Unknown");
  const sidebarWidth = usePanelWidth("lumen.sidebar.width", 238, 176, 360);
  const [boardId, setBoardId] = useState<string>(), [naming, setNaming] = useState(0);
  const [look, setLook] = useState<Look>(readLook);
  const [tabs, setTabs] = useState(readTabs);
  // The newest tabs, and how far down the open one is, for handlers that run between drawings.
  const tabsNow = useRef(tabs), reached = useRef({ key: tabs.open, y: 0 }), settling = useRef<() => void>(undefined);
  const [readerState, setReaderState] = useState<ReaderState>({ folder: null, last: null });
  const [readerRequest, setReaderRequest] = useState(0);
  const [readerReturnPlace, setReaderReturnPlace] = useState<ReaderDrillPlace>();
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
      boardId: page === "board" ? boardId : undefined,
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
    setBoardId(n.boardId);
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
  // What the learner pressed while "Use AI" was off; Accept turns it on and carries on with it.
  const [aiAsked, setAIAsked] = useState<{ run: () => void }>();
  function withAI(run: () => void) {
    if (!w || w.preferences.aiEnabled || !allowed()) run();
    else setAIAsked({ run });
  }
  const useAI = (on: boolean) => choose((current) => ({ ...current, preferences: { ...current.preferences, aiEnabled: on } }));
  function assist(context: ContextItem[], action?: AIAction, then?: () => void) {
    withAI(() => { openStudio(context, action); then?.(); });
  }
  function openStudio(context: ContextItem[] = [], action?: AIAction) {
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
    undoId,
    status,
    storageError,
    stopped,
    readOnly,
    free,
    mutate,
    record,
    update,
    mutateLatest,
    choose,
    external,
    act,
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
    // Lumen opens at Today with the tabs from last time beside it, unless an address says otherwise.
    resumeLockedTest(state);
    if (storageNotice()) sNotice(storageNotice());
  }, { say: (message) => notify(message) });
  useEffect(() => { wear(look, w?.preferences.palette); }, [look, w?.preferences.palette]);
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
      if (e.metaKey && !e.ctrlKey && !e.altKey && e.key === "ArrowUp" && !target?.closest("input, textarea, select, [contenteditable]") && !document.querySelector("[role=dialog]") && w && allowed()) {
        const above = up(steps, position());
        if (above?.go) { e.preventDefault(); openGoal(above.go); }
      }
      // In the Mac app these are free. In a browser they belong to the browser's own tabs.
      if (window.lumenDesktop && !document.querySelector("[role=dialog]")) {
        if (e.ctrlKey && e.key === "Tab") { e.preventDefault(); stepTab(e.shiftKey ? -1 : 1); }
        else if (e.metaKey && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); const { list } = tabsNow.current; pickTab((e.key === "9" ? list.at(-1) : list[Number(e.key) - 1])?.key ?? ""); }
      }
      // The Mac's web view reads this key as "back a page" outside of writing.
      if (window.lumenDesktop && e.key === "Backspace" && !e.metaKey && !target?.closest("input, textarea, select, [contenteditable]")) e.preventDefault();
      if (e.key === "Escape") {
        setReaderFocus(false);
        if (menu) document.querySelector<HTMLElement>(".drawer-button")?.focus();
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
      if (n.boardId && !w.boards?.some((b) => b.id === n.boardId && !b.gone)) n.boardId = undefined;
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
    // Every move, however it was made, ends up in a tab.
    const left = reached.current, { tabs: arrived, back } = arrive(prune(w, scrolled(tabsNow.current, left.key, left.y)), current);
    // The tab just left may show something that was removed, so it is looked at once more.
    const next = prune(w, arrived);
    putTabs(next);
    if (next.open !== left.key) {
      if (back) restorePosition(back.at);
      settle(next.open, next.list.find((t) => t.key === next.open)?.y);
    }
  }, [w, hashReady, page, selected, sourceId, studyFileId, studyFileRevisionId, sourceRevision, sourcePage, assignmentId, courseId, sessionId, quizRunId, quizItemId, quizOrigin, noteId, mode, guideId, guideBlock, boardId]);
  // Tabs and how far down each was read. Reading on doesn't redraw the page.
  function putTabs(next: Tabs) {
    if (next === tabsNow.current) return;
    tabsNow.current = next;
    setTabs(next);
    if (!readOnly) writeTabs(next);
  }
  function settle(key: string, y = 0) {
    settling.current?.();
    reached.current = { key, y };
    if (justJumped()) return;
    if (y) settling.current = settleAt(y, () => { settling.current = undefined; });
    else window.scrollTo(0, 0);
  }
  useEffect(() => {
    let timer = 0;
    const keep = () => { clearTimeout(timer); const { key, y } = reached.current, next = scrolled(tabsNow.current, key, y); if (next !== tabsNow.current) { tabsNow.current = next; if (!readOnly) writeTabs(next); } };
    const scroll = () => { if (settling.current) return; reached.current = { key: tabsNow.current.open, y: Math.round(window.scrollY) }; clearTimeout(timer); timer = window.setTimeout(keep, 400); };
    const hide = () => { if (document.visibilityState === "hidden") keep(); };
    window.addEventListener("scroll", scroll, { passive: true }); window.addEventListener("pagehide", keep); document.addEventListener("visibilitychange", hide);
    return () => { clearTimeout(timer); window.removeEventListener("scroll", scroll); window.removeEventListener("pagehide", keep); document.removeEventListener("visibilitychange", hide); };
  }, [readOnly]);
  function leaveFor(n: Navigation) { restorePosition(n); if (n.page !== "ai") setAIAction(undefined); sMenu(false); sq(""); }
  function pickTab(key: string) {
    const tab = tabsNow.current.list.find((t) => t.key === key);
    if (tab && key !== tabsNow.current.open && allowed()) leaveFor(tab.at);
  }
  function shutTab(key: string) {
    if (!allowed()) return;
    const { tabs: next, show } = closeTab(scrolled(tabsNow.current, reached.current.key, reached.current.y), key);
    putTabs(next);
    if (show) { leaveFor(show.at); settle(show.key, show.y); }
  }
  function shutOthers(key: string) {
    if (!allowed()) return;
    const now = scrolled(tabsNow.current, reached.current.key, reached.current.y), mine = now.list.find((t) => t.key === key);
    if (!mine) return;
    putTabs({ open: now.open === TODAY ? TODAY : key, list: now.list.filter((t) => t.key === TODAY || t.key === key) });
    if (now.open !== key && now.open !== TODAY) { leaveFor(mine.at); settle(key, mine.y); }
  }
  const stepTab = (by: number) => { const { list, open } = tabsNow.current; pickTab(list[(list.findIndex((t) => t.key === open) + by + list.length) % list.length].key); };
  useEffect(() => window.lumenDesktop?.reader?.onOpen(() => setReaderRequest((request) => request + 1)), []);
  useEffect(() => window.lumenDesktop?.reader?.onError(sNotice), []);
  const folderMenu = useContextMenu();
  useAgentRequests(
    readOnly ? null : w,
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
  // An open board takes these itself: the file lands on it, and the capture is a note.
  const onBoard = page === "board" && !!boardId;
  useEffect(() => window.lumenDesktop?.onCapture(() => { if (!onBoard) beginCapture(); }));
  useEffect(() => window.lumenDesktop?.onCloseTab?.(() => { const { open } = tabsNow.current; if (open !== TODAY && !document.querySelector("[role=dialog]")) shutTab(open); }));
  useEffect(() =>
    window.lumenDesktop?.onFile((file) => {
      if (onBoard) return;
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
    let kept = false;
    act((current) => {
      if (activeTest(current) || current.sessions.some(lockedSetTest))
        throw new Error("Capture was not saved because a test is now active.");
      if (current.notes.some((n) => n.id === note.id)) { kept = true; return current; }
      if (!source) keepablePage(current, note);
      kept = true;
      return {
        ...current,
        notes: [...current.notes, note],
        sources: source ? [...current.sources, source] : current.sources,
      };
    }, { undo: "leave", now: true });
    if (kept) sNotice("Capture added. Check the save bar before closing.");
    return kept;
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
  // A notice about one action can carry that action's undo step, as an Undo beside it or as a sentence
  // about the save bar. Either goes when a newer change replaces the step.
  const [noticeStep, setNoticeStep] = useState<{ text: string; id: number; promise?: string }>();
  const notify = (message: string, undoes?: number, promise?: string) => {
    sNotice(message);
    setNoticeStep(undoes === undefined ? undefined : { text: message, id: undoes, promise });
  };
  const noticeUndo = noticeStep && noticeStep.text === notice && noticeStep.id === undoId && allowed() ? noticeStep : undefined;
  const goBack = (id: number) => {
    const result = revert(id);
    if (result === "gone") notify("Nothing was undone, because something newer was saved since.");
    else if (result === "touched") notify("Nothing was undone, because something saved since uses or changes the same thing.");
    else if (noticeStep?.id === id) notify("");
  };
  useEffect(() => {
    onRepairUnsaved((why) => sNotice("A picture from an old backup shows, but its repaired copy could not be saved. Lumen will try again. " + why));
    return () => onRepairUnsaved(undefined);
  }, []);
  const backupBusy = useExportBusy(backupJob);
  useAutoBackup(readOnly ? null : w, notify);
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
    if (p !== "reader") setReaderReturnPlace(undefined);
    setQuizRunId(p === "quiz" ? quizTest?.id : undefined);
    setQuizOrigin(undefined);
    if (p !== "courses") {
      setGuideId(undefined);
      setGuideBlock(undefined);
    }
    setQuizItemId(undefined);
    setStudyFileId(undefined);
    setStudyFileRevisionId(undefined);
    setBoardId(undefined);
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
  /** A board by its id, or the page with all of them. */
  function openBoard(id?: string) {
    if (!allowed()) return;
    sCourse(undefined);
    go("board");
    setBoardId(id === "new" ? undefined : id);
    if (id === "new") setNaming((n) => n + 1);
  }
  function sendToBoard(source: string, revision: string, to?: string) {
    if (!w || !allowed()) return;
    let went: ReturnType<typeof sendReading> | undefined, there = false;
    const step = act((lib) => {
      const from = lib.sources.find((s) => s.id === source), text = from?.revisions.find((r) => r.id === revision);
      if (!from || !text) throw new Error("That reading was removed.");
      went = sendReading(lib, from, text, to, deviceId(), innerWidth >= 900);
      there = went.w === lib;
      return went.w;
    }, { undo: "separate" });
    if (!went || (step === undefined && !there)) return;
    if (went.printed) keepPageView(went.card, true);
    const place = went.w.boards!.find((b) => b.id === went!.board)!.cards.find((c) => c.id === went!.card)!.place;
    if (to) keepView(to, { x: 40 - place.x, y: 60 - place.y, zoom: 1 });
    openBoard(went.board);
  }
  /** The questions made by hiding words in a reading: the ones to go over now, or all of them. */
  function goOver(id: string) {
    if (!w || !allowed()) return;
    const saved = w.assessmentRuns?.find((run) => run.submitted === undefined && run.mode === "practice" && run.collectionId === id), c = w.questionCollections?.find((c) => c.id === id);
    if (saved) return openQuizRun(saved.id);
    if (!c) return;
    const due = c.items.filter((q) => ["new", "missed", "due"].includes(standing(w, q))), next = startRun(w, c, "practice", due.length ? due : c.items);
    if (mutate(next) !== false) openQuizRun(next.assessmentRuns!.at(-1)!.id);
  }
  function openSet(s: SetData) {
    if (!allowed()) return;
    ss(s.id);
    go("set");
  }
  // Reader stars become ordinary cards so they are reviewed, scheduled and backed up.
  function addStarred(title: string, entries: StarredEntry[]) {
    if (!w) return undefined;
    const result = addStarredSet(w.sets, title, entries);
    return mutate({ ...w, sets: result.sets }) === false ? undefined : result;
  }
  // Never rewrites cards under a test in progress.
  function refreshStarred(title: string, define: (term: string) => string | undefined) {
    if (allowed()) external((current) => refreshStarredSet(current, title, define));
  }
  function create() {
    if (!w || !allowed()) return;
    const s = newSet();
    if (mutate({ ...w, sets: [...w.sets, s] }) === false) return;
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
    const test = activeTest(w);
    const scope = typePracticeScope(w.assessmentRuns?.find((run) => run.id === runId)?.collectionId)?.scope;
    const course = scope?.startsWith("course:") ? w.courses.find((entry) => entry.id === scope.slice(7)) : undefined;
    if (course && !test) {
      openCourseTab(course, "Quizzes");
    } else {
      sCourse(undefined);
      go("quiz");
    }
    setQuizRunId(test?.id ?? runId);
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
  /** Starts at once, the way this set was last practiced. A test locks the other tabs, so it shows its choices first. */
  function practice(m: Mode, setId = selected) {
    const set = w?.sets.find((entry) => entry.id === setId);
    if (!w || !set || m === "Test" || !set.cards.some(studyableCard)) return setup(m, setId);
    if (!allowed()) return;
    const next = startNow(w, setId, m), idle = (s: Session) => s.mode === m && s.setIds.length === 1 && s.setIds[0] === setId && !s.reviewFrom && untouched(s);
    if (!next.questions.length) return setup(m, setId);
    writeSetMode(setId, m);
    if (mutate({ ...w, sessions: [...w.sessions.filter((s) => !idle(s)), next] }) !== false) resumeStudy(next);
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
    if (mutate({ ...w, sessions: [...w.sessions, s] }) === false) return;
    resumeStudy(s);
  }
  function startReaderDrill(title: string, entries: StarredEntry[], place: ReaderDrillPlace) {
    if (!w || !allowed()) return;
    const unfinished = findReaderDrill(w.sessions, place.folder, place.path);
    if (unfinished) {
      saveReaderDrillPlace(unfinished.id, { ...place, courseId });
      resumeStudy(unfinished);
      return;
    }
    if (!entries.length) return;
    const { sets, set } = addStarredSet(w.sets, title, entries);
    const terms = new Set(entries.map(({ term }) => term));
    const candidates = { ...set, cards: set.cards.filter((card) => terms.has(card.term.trim())) };
    const session = createSession({ ...w, sets: [candidates] }, [set.id], "Learn", { ...defaults, count: 7 });
    if (!session.questions.length) return;
    saveReaderDrillPlace(session.id, { ...place, courseId });
    if (mutate({ ...w, sets, sessions: [...w.sessions, session] }) === false) return;
    resumeStudy(session);
  }

  async function returnToLesson(place: ReaderDrillPlace) {
    const reader = window.lumenDesktop?.reader;
    if (!allowed() || !reader) return;
    try {
      let state = readerState;
      if (place.folder !== state.folder) {
        const switched = await reader.switchFolder?.(place.folder);
        if (!switched) throw new Error("This lesson folder is no longer linked.");
        state = switched;
      }
      if (place.path !== state.last) state = await reader.open(place.path);
      if (!allowed()) return;
      setReaderState(state);
      sCourse(w?.courses.some((course) => course.id === place.courseId) ? place.courseId : undefined);
      go("reader");
      setReaderReturnPlace(place);
    } catch (error) {
      sNotice(String(error));
    }
  }

  function startReview(from: "home" | "stats" | undefined, setId?: string) {
    if (!w || !allowed()) return;
    const next = dueReviewSession(w, setId ? [setId] : undefined);
    const saved = [...w.sessions].reverse().find((s) =>
      !s.done && s.questions.length && s.options.filter === "due" && (s.reviewFrom || !from) &&
      (setId ? s.setIds.length === 1 && s.setIds[0] === setId :
        s.setIds.length > 1 || next?.setIds.length === 1 && s.setIds[0] === next.setIds[0]));
    if (saved) resumeStudy(saved);
    else if (next) start({ ...next, ...(from && { reviewFrom: from }) });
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
    if (mutate(next) === false) return;
    openQuizRun(next.assessmentRuns!.at(-1)!.id);
  }
  function startMixedQuestions() {
    if (!w || !allowed()) return;
    const saved = w.assessmentRuns?.find((run) =>
      run.collectionId === HOME_MIXED_ID && run.mode === "practice" && run.submitted === undefined);
    if (saved) {
      openQuizRun(saved.id);
      return;
    }
    const built = buildLearnerPractice(w, {}, HOME_MIXED_COUNT);
    const items = built.items.map(({ q }) => q);
    if (!items.length) {
      sNotice("Add reviewed questions before starting mixed practice.");
      return;
    }
    const time = Date.now();
    const next = startRun(w, { id: HOME_MIXED_ID, title: "Mixed practice", items, updated: time },
      "practice", items, 0, time, { origins: originsOf(built.items), profile: built.profile });
    if (!record(next)) return;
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
    if (mutate({ ...w, sets: [...w.sets, copy] }) === false) return;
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
    if (act((current) => trashSets(current, ids), { undo: "separate" }) === undefined) return;
    if (page === "set" || page === "editor") go("sets");
    notify(`${one ? "Set" : chosen.length + " sets"} moved to Recently deleted.`);
  }
  const deleteSet = (s: SetData) => deleteSets([s.id]);
  // Organizing writes apply to the latest workspace and stay undoable.
  function changeSets(ids: string[], patch: (s: SetData) => Partial<SetData>) {
    return mutateLatest((current) => ({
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
      const step = changeSets(ids, () => ({ archived: true }));
      notify(`Archived ${named(ids)}.`, step, "Undo is in the top bar.");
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
    const step = mutateLatest((current) => ({
      ...current,
      courses: current.courses.filter((item) => item.id !== course.id),
      notes: current.notes.map((note) =>
        note.body.includes(link) ? unlinkNoteFromCourse(note, course) : note,
      ),
    }));
    if (step === undefined) return;
    if (courseId === course.id) {
      sCourse(undefined);
      go("courses");
    }
    notify("Course deleted.", step, "Undo is in the top bar.");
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
  // Which course each thing belongs to, worked out again only when one of them changes.
  const index = useMemo(() => (w ? courseIndex(w) : undefined), [w?.courses, w?.sets, w?.sources, w?.notes, w?.questionCollections, w?.guides, w?.artifacts]);
  useEffect(() => { document.title = (w ? nameOf(w, position()) + " · " : "") + "Lumen"; });
  if (!w || !index)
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
  const here = position(), course = courseOf(w, index, here), section = page === "courses" && course ? courseTab(navigation.tabs[course.id], hasCourseGuide(w, course.id)) : undefined;
  const steps = matches ? [{ label: "Search", go: { page } as Goal }, { label: query.trim() }] : pathTo(w, course, here, section);
  const verb = course && page !== "ai" ? undefined : verbOf(page), hubOf = verb?.tabs?.includes(hubTabOf(page)) ? verb : undefined;
  const part: Part | undefined = page === "board" ? "boards" : page === "settings" || page === "trash" ? page : course || page === "courses" ? "courses" : verb?.id;
  const practising = quizInProgress(w, page, activeTest(w)?.id ?? quizRunId);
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
      openStudio();
      return;
    }
    go(p);
  }
  function resumeLesson() {
    if (!allowed() || !reachable("reader")) return;
    const course = w?.courses.find((entry) => navigation.lessonFolders?.[entry.id] === readerState.folder);
    if (course && readerState.folder) {
      void openCourseLessons(course.id, readerState.folder);
    } else {
      setReaderFocus(false);
      openPage("reader");
    }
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
  function openPart(p: Part) {
    if (p === "boards") openBoard();
    else if (p === "courses") openPage("courses");
    else if (p === "settings" || p === "trash") go(p);
    else openPage(verbTarget(verbs.find((v) => v.id === p)!));
  }
  function openGoal(to: Goal) {
    const at = w!.courses.find((c) => c.id === to.courseId);
    if (matches) sq("");
    else if (at) openCourseTab(at, to.section === "Overview" ? courseTab(undefined, hasCourseGuide(w!, at.id)) : to.section ?? "Overview");
    else if (to.page === "set") { if (allowed()) { ss(to.selected ?? ""); go("set"); } }
    else if (to.page === "board") openBoard();
    else openPage(to.page);
  }
  // Opens a place from the panel. If it has a tab already, that tab comes back as it was left.
  function openPlace(n: Navigation) {
    if (!allowed()) return;
    if (tabKey(n) === tabsNow.current.open) return;
    leaveFor(n);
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
  const folded = !!navigation.collapsed;
  const fold = () => setNavigation((n) => ({ ...n, collapsed: !n.collapsed }));
  const pickLook = (next: Look) => { keepLook(next); setLook(next); };
  const beside: Beside | undefined = matches || practising ? undefined
    : page === "courses" && course && section && !quizRunId ? { label: "Course sections", value: section, options: courseTabsFor(hasCourseGuide(w, course.id)).map((t) => ({ id: t, label: t })), pick: (t) => openCourseTab(course, t) }
    : hubOf ? { label: `${hubOf.label} sections`, value: hubTabOf(page), options: hubOf.tabs!.filter(reachable).map((p) => ({ id: p, label: routes[p].label, warm: p })), pick: (p) => openPage(p as Page) } : undefined;
  // Where each page is chosen: one case per page id (see the `Page` union in model.ts).
  // A case whose data is missing (no set, no session) falls through to the "no longer available" screen.
  const barEnd = page === "set" && set && !matches && (
    <button className="strip-text" onClick={() => assist([{ kind: "card", id: set.id, title: set.title, text: set.cards.map((c) => c.term + ": " + c.definition).join("\n").slice(0, 6000) }])}><Sparkles size={14} aria-hidden /><span>Explore with AI</span></button>
  );
  const renderPage = () => {
    switch (page) {
    case "file-study":
      return <FileStudyPage w={w} change={(transform, immediate) => external(current =>
        activeTest(current) || current.sessions.some(lockedSetTest) ? current : transform(current), immediate)} />;
    case "board":
      return <BoardPage key={boardId ? "board" : "all" + naming} naming={naming > 0} w={w} boardId={boardId} update={update} readOnly={readOnly || stopped} saveState={status} open={openBoard} />;
    case "home":
      return (
        <HomePage
        w={w} statsNow={statsNow} openSource={openSource} openNote={openNote} allowed={allowed}
        openCourseTab={openCourseTab} markReading={markReading}
        resumeStudy={resumeStudy} openQuizRun={openQuizRun}
        startReview={startReview} startQuestionReview={startQuestionReview} startMixedQuestions={startMixedQuestions}
        resumeLesson={reachable("reader") && readerState.last ? {
          title: fileLabel(readerState.last.split(/[\\/]/).at(-1) || readerState.last),
          open: resumeLesson,
        } : undefined}
        openPage={openPage} beginCapture={beginCapture} openGuideAt={openGuideAt}
        folderNotices={folderNotices} openCourse={openCourse} go={go} openBoard={openBoard} practice={practice}
      />
      );
    case "decks":
      return (
        <StudyDecks w={w} change={record} start={start}
          resumeSession={(id) => {
            const session = w.sessions.find((s) => s.id === id);
            if (session) resumeStudy(session);
          }}
          openSource={openSource} readCitation={readQuizCitation}
          openCourse={openCourse} manage={() => openPage("questions")} add={() => beginCapture()} />
      );
    case "sets":
      return (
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
            study: (s) => practice(readSetMode(s.id), s.id),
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
      );
    case "set":
      if (set) return (
        <SetPage
          set={set}
          w={w}
          unfinished={unfinished}
          setup={setup}
          practice={practice}
          go={go}
          resumeStudy={resumeStudy}
          updateSet={updateSet}
          duplicate={duplicate}
          deleteSet={deleteSet}
          notify={notify}
        />
      );
      break;
    case "editor":
      if (set) return (
        <Editor
          set={set}
          w={w}
          updateLatest={(setId, fn, separateUndo = false, now = false) =>
            act((current) => ({
              ...current,
              sets: current.sets.map((x) => (x.id === setId ? fn(x) : x)),
            }), { undo: separateUndo ? "separate" : "join", now })
          }
          back={() => go("set")}
          study={() => practice(readSetMode(set.id))}
          notify={notify}
        />
      );
      break;
    case "setup":
      return (
        <StudySetup
          key={mode + selected}
          w={w}
          setIds={[selected]}
          mode={mode}
          pick={sm}
          start={(s) => {
            // How it was set up here is how it starts next time.
            if (s.setIds.length === 1) { writeSetMode(s.setIds[0], s.mode); writeSetOptions(s.setIds[0], s.mode, s.options); }
            start(s);
          }}
          back={() => go(set ? "set" : "sets")}
        />
      );
    case "study": {
      const lesson = session && window.lumenDesktop?.reader ? readerDrillPlace(session.id) : undefined;
      if (session) return (
        <Study
          key={session.id}
          s={session}
          backLabel={lesson ? "lesson" : session.reviewFrom === "home" ? "Today" : session.reviewFrom === "stats" ? "Progress" : "set"}
          w={w}
          change={changeSession}
          abandon={() => abandonSetTest(session)}
          back={() => {
            if (lesson) {
              void returnToLesson(lesson);
              return;
            }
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
            if (s.questions.length) {
              if (lesson) saveReaderDrillPlace(s.id, lesson);
              start({ ...s, reviewFrom: session.reviewFrom });
            } else
              notify(
                "The original cards are unavailable. Restore them or create a new set.",
              );
          }}
          reviewDue={() => {
            const next = dueReviewSession(w, session.setIds);
            if (next) {
              if (lesson) saveReaderDrillPlace(next.id, lesson);
              start({ ...next, reviewFrom: session.reviewFrom });
            }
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
      );
      break;
    }
    case "reader":
      if (window.lumenDesktop?.reader) return (
        <FolderReader
          key={readerState.folder}
          state={readerState}
          change={(state) => {
            if (courseId && navigation.lessonFolders?.[courseId] !== state.folder) sCourse(undefined);
            setReaderState(state);
          }}
          focused={readerFocus}
          toggleFocus={() => setReaderFocus((focused) => !focused)}
          starredSet={{ add: addStarred, open: openSet, drill: startReaderDrill, refresh: refreshStarred }}
          returnPlace={readerReturnPlace}
          practiceOpen={!!(readerState.folder && readerState.last &&
            findReaderDrill(w.sessions, readerState.folder, readerState.last))}
        />
      );
      break;
    case "sources":
      return (
      <SourcesPage
              w={w} studyFileId={studyFileId} studyFileRevisionId={studyFileRevisionId} setStudyFileId={setStudyFileId}
              openSource={openSource} act={act} mutateLatest={mutateLatest} external={external}
              openSet={openSet} courseId={courseId} openStudyFile={openStudyFile}
              folderImport={folderImport} setFolderImport={setFolderImport}
              sourceId={sourceId} noteId={noteId} setNoteId={setNoteId}
              quizRunId={quizRunId} quizItemId={quizItemId} quizOrigin={quizOrigin}
              assignmentId={assignmentId} sourceRevision={sourceRevision}
              sourcePage={sourcePage} setSourcePage={setSourcePage}
              allowed={allowed} openQuizRun={openQuizRun} restorePosition={restorePosition}
              openCourseTab={openCourseTab} beginCapture={beginCapture} markReading={markReading}
              assist={assist} setQuestionSeed={setQuestionSeed} setCollectionId={setCollectionId}
              go={go} notify={notify} ss={ss} sendToBoard={sendToBoard} goOver={goOver}
            />
      );
    case "courses": {
      return (
      <CoursesPage
              w={w} courseId={courseId} quizRunId={quizRunId} quizItemId={quizItemId}
              guideId={guideId} guideBlock={guideBlock}
              navigation={navigation} setNavigation={setNavigation}
              setGuideId={setGuideId} setGuideBlock={setGuideBlock}
              setQuizRunId={setQuizRunId} setQuizItemId={setQuizItemId}
              mutate={mutate} act={act} record={record} toggleCoursePin={toggleCoursePin}
              openSource={openSource} readQuizCitation={readQuizCitation} openNote={openNote}
              beginCapture={beginCapture} setCourseSet={setCourseSet} readerState={readerState}
              setCourseLessonFolder={setCourseLessonFolder} openCourseLessons={openCourseLessons}
              openPage={openPage} folderNotices={folderNotices}
              importFolderFile={importFolderFile} dismissFolderNotice={dismissFolderNotice}
              deleteCourse={deleteCourse}
              setAISeed={setAISeed} setAIChapter={setAIChapter} setAIObjective={setAIObjective}
              setAIBatch={setAIBatch} setAIFormat={setAIFormat} setAITarget={setAITarget}
              setAIArtifact={setAIArtifact}
              go={go} practice={practice} ss={ss} resumeStudy={resumeStudy}
              allowed={allowed} markReading={markReading} openQuizRun={openQuizRun} startReview={startReview} openGuideAt={openGuideAt}
              setCollectionId={setCollectionId} setQuestionSeed={setQuestionSeed}
              openStudyFile={openStudyFile} openCourse={openCourse} assist={assist} withAI={withAI}
            />
      );
    }
    case "quiz":
      return (
        <QuizPage
        w={w} record={record} openSource={openSource} readQuizCitation={readQuizCitation}
        quizRunId={quizRunId} quizItemId={quizItemId} quizOrigin={quizOrigin}
        openQuizRun={openQuizRun} go={go} setCollectionId={setCollectionId}
        setQuestionSeed={setQuestionSeed} openCourse={openCourse} setNavigation={setNavigation}
        sScope={sScope} notify={notify}
        setAISeed={setAISeed} setAIChapter={setAIChapter} setAIObjective={setAIObjective}
        setAIBatch={setAIBatch} setAIFormat={setAIFormat} setAITarget={setAITarget}
        setAIArtifact={setAIArtifact} withAI={withAI}
      />
      );
    case "guides":
      return (
        <StudyGuides w={w} change={mutate} record={record} changeLatest={mutateLatest} notify={notify} guideId={guideId} block={guideBlock}
          onOpen={(id) => { setGuideId(id || undefined); setGuideBlock(undefined); }}
          openInCourse={openCourseGuide} />
      );
    case "questions":
      return (
        <Assessments
          key={collectionId + (questionSeed ? `|${questionSeed.id}|${questionSeed.revision}|${questionSeed.excerpt}` : "")}
          initialCollectionId={collectionId}
          runId={quizRunId}
          reviewItemId={quizItemId}
          onRunChange={(id) => { setQuizRunId(id || undefined); setQuizItemId(undefined); }}
          w={w}
          change={record}
          act={act}
          organizeLatest={mutateLatest}
          undoId={undoId}
          goBack={goBack}
          seed={questionSeed}
          openSource={openSource}
          readCitation={readQuizCitation}
          assist={assist}
        />
      );
    case "ai":
      return (
        <AIPage
        w={w} mutate={mutate} update={update} openSource={openSource} openCourse={openCourse} go={go} ss={ss}
        aiSeed={aiSeed} aiArtifact={aiArtifact} aiChapter={aiChapter} aiObjective={aiObjective}
        aiBatch={aiBatch} aiFormat={aiFormat} aiTarget={aiTarget} aiAction={aiAction} withAI={withAI}
      />
      );
    case "trash":
      return (
        <TrashPage w={w} mutateLatest={mutateLatest} notify={notify} />
      );
    case "stats":
      return (
      <StatsPage
              w={w} openQuizRun={openQuizRun}
              allAttempts={allAttempts} checked={checked} correct={correct} known={known}
              due={due} reviews={reviews} activeCards={activeCards}
              resumeStudy={resumeStudy} go={go} startReview={startReview} allowed={allowed}
              ss={ss} openSource={openSource} openGuideAt={openGuideAt} openNote={openNote} openBoard={openBoard} openCourse={openCourse}
            />
      );
    case "settings":
      return (
        <SettingsPage
          look={look} setLook={pickLook}
          useAI={(on) => { if (!on || aiNoticeSeen()) useAI(on); else setAIAsked({ run: () => {} }); }}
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
      );
    }
    return (
        <Empty title="This item is no longer available">
          <button onClick={() => go("home")}>Return to overview</button>
        </Empty>
    );
  };

  return (
    <div className="app-shell" onPointerOverCapture={warmIntent} onFocusCapture={warmIntent} style={{ "--panel": `${sidebarWidth.width}px` } as React.CSSProperties} data-page={page} data-board={page === "board" && !!boardId && !matches || undefined}
      data-reading-focus={page === "reader" && readerFocus && !matches && !!readerState.last || undefined} data-folded={folded || undefined} data-beside={beside ? "" : undefined}>
      <Tooltips />
      <ConfirmHost />
      {folderMenu.element}
      <a className="skip-link" href="#main-content" onClick={event => {
        event.preventDefault();
        document.getElementById("main-content")?.focus();
      }}>
        Skip to learning content
      </a>
      <header className="strip" data-tauri-drag-region="deep">
        <StripEnd side="left">
          <button className="strip-button drawer-button" data-stale={backup.stale || undefined} aria-label="Toggle navigation" aria-controls="workspace-side" aria-expanded={menu} onClick={() => { sMenu(!menu); if (!menu) requestAnimationFrame(() => document.querySelector<HTMLElement>(".rail [aria-current], .rail button")?.focus()); }}><Menu size={17} aria-hidden /></button>
          <button className="strip-button fold-button" aria-label={folded ? "Show the side panel" : "Hide the side panel"} aria-controls="workspace-sidebar" aria-expanded={!folded} onClick={fold}><PanelLeft size={16} aria-hidden /></button>
        </StripEnd>
        <TabStrip w={w} index={index} tabs={tabs} enabled={allowed()} menu={folderMenu} pick={pickTab} shut={shutTab} shutOthers={shutOthers} shift={(key, to) => putTabs(moveTab(tabsNow.current, key, to))} add={() => setPalette(true)} />
        <StripEnd side="right">
          {undoId !== undefined && allowed() && page !== "board" && <button className="strip-button" aria-label="Undo last change" onClick={() => goBack(undoId)}><Undo2 size={16} aria-hidden /></button>}
          <span className="save-bar" data-state={storageError ? "failed" : status.startsWith("Saving") ? "busy" : undefined} data-tip={storageError ? undefined : status}>
            {storageError ? <CircleAlert size={15} aria-hidden /> : status.startsWith("Saving") ? <LoaderCircle size={15} aria-hidden /> : <Check size={15} aria-hidden />}<span role="status" className={storageError ? undefined : "sr-only"}>{status}</span>
          </span>
          <button className="strip-button" aria-label="Search" data-keys="⌘K" disabled={!allowed()} onClick={() => setPalette(true)}><Search size={16} aria-hidden /></button>
          <button className="strip-button capture-button" aria-label="Quick capture" data-keys="⇧⌘C" disabled={!allowed()} onClick={() => beginCapture()}><Plus size={17} aria-hidden /></button>
          <LookSwitch look={look} pick={pickLook} />
          {allowed() && backup.stale && <button className="strip-pill" aria-disabled={backupBusy} data-tip={backup.label} onClick={async () => {
            if (backupBusy) return;
            await downloadCompleteBackup(w);
            setBackupTick((n) => n + 1);
          }}><CloudUpload size={14} aria-hidden /><span>Back up</span></button>}
        </StripEnd>
      </header>
      {menu && <div className="scrim" onClick={() => sMenu(false)} />}
      <div className="side" id="workspace-side" data-open={menu || undefined}>
        <Rail part={part} look={look} trash={w.trash?.length ?? 0} backup={backup} enabled={allowed()} open={openPart} turn={pickLook} keys={() => setShortcuts(true)} />
        <SidePanel w={w} index={index} here={here} section={section} courseId={course?.id} pins={navigation.pins} enabled={allowed()} menu={folderMenu} folders={page === "sets"}
          open={openPlace} openCourse={openCourse} openSection={openCourseTab} openAll={() => openPage("courses")} openLoose={openPage}
          addBoard={() => openBoard("new")} addReading={() => beginCapture(true)} pin={toggleCoursePin} rename={(c) => setCourseRename({ id: c.id, title: c.title })} remove={(c) => void deleteCourse(c)}
          newFolder={() => setFolderPrompt({ action: "new" })} openFolder={(id) => { sScope(id); go("sets"); }} folderItems={folderItems} />
      </div>
      <PanelResize panel={sidebarWidth} label="Resize the side panel" controls="workspace-sidebar" side="left" className="side-resize" />
      <PathBar steps={steps} here={matches ? { page: "sets" } : here} enabled={allowed()} open={openGoal} beside={beside}>{barEnd}</PathBar>
      <div className="main-shell">
        {(storageError || page !== "settings") && <div className="save-more">
          {page !== "settings" && (
            <ExportStatus
              job={backupJob}
              label="backup"
              cancellable
              onRetry={async () => {
                await downloadCompleteBackup(w);
                setBackupTick((n) => n + 1);
              }}
              onDownloadInstead={() => downloadBackupInstead()}
              canDownloadInstead={canDownloadBackupInstead}
            />
          )}
          {storageError && <div className="save-failed" role="alert">
              <p>{storageError}</p>
              {stopped ? (
                <button className="small" onClick={() => location.reload()}>
                  Reload
                </button>
              ) : (
                <button className="small" onClick={persist}>
                  Retry save
                </button>
              )}
              <button
                className="small"
                onClick={async () => {
                  // Media unreadable from storage is listed as missing in the draft.
                  const b = await exportBackup(w, (h) =>
                    getBlob(h).catch(() => undefined),
                  );
                  download("lumen-unsaved-draft.lumen.zip", b.blob);
                  if (b.missing.length) notify(`Draft exported${leftOut(w, b.missing)}`);
                }}
              >
                Export draft
              </button>
          </div>}
        </div>}
        {readOnly && <ReadingOnly free={free} />}
        {stopped && !readOnly && <NoMoreTyping />}
        {notice && (
          <div className="notice" role="status">
            <span>{notice}{noticeUndo?.promise && " " + noticeUndo.promise}</span>
            {page !== "sources" && allowed() && w.readingImports?.some((draft) => draft.status === "pending") && (
              <button className="quiet small" onClick={() => openSource()}>Review reading imports</button>
            )}
            {noticeUndo && !noticeUndo.promise && (
              <button
                className="quiet small"
                onClick={() => goBack(noticeUndo.id)}
              >
                Undo
              </button>
            )}
            <button className="quiet icon" aria-label="Dismiss message" onClick={() => sNotice("")}>
              ✕
            </button>
          </div>
        )}
        <main id="main-content" tabIndex={-1}>
          {(page === "sets" || page === "decks") && !matches && (
            <div className="group-by" role="group" aria-label="Group cards by">
              <span className="muted small">Group by</span>
              <button className="quiet small" aria-pressed={page === "sets"} onClick={() => openPage("sets")}>Set</button>
              <button className="quiet small" aria-pressed={page === "decks"} onClick={() => openPage("decks")}>Grouped decks</button>
            </div>
          )}
          <Suspense fallback={<p className="muted page-loading" role="status">Loading…</p>}>
          {matches ? (
            <SearchResults
              w={w}
              query={query}
              setQuery={sq}
              matches={matches}
              clear={() => sq("")}
              openSet={openSet}
              favoriteSet={(s) => updateSet({ ...s, favorite: !s.favorite })}
              studySet={(s) => practice(readSetMode(s.id), s.id)}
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
          ) : renderPage()}
          </Suspense>
        </main>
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
          board={openBoard}
          inside={(text) => sq(text)}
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
      {aiAsked && (
        <AINoticeDialog
          w={w}
          close={() => setAIAsked(undefined)}
          accept={() => {
            setAIAsked(undefined);
            if (!useAI(true)) return;
            markAINoticeSeen();
            aiAsked.run();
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
              ["⌘↑", "Go up one level"],
              ...(window.lumenDesktop ? [["⌘1 to ⌘9", "Go to a tab"], ["Ctrl Tab", "Next tab"], ["⌘W", "Close the tab"]] : [["← →", "Move along the open tabs, when one is focused"], ["Delete", "Close the focused tab"]]),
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
            restoring.current = undefined;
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
              This backup was made without{" "}
              {nameMissing(restore.workspace, restore.missing)}. Everything
              else restores.
            </p>
          )}
          <p>
            This adds the backup's objects to your workspace in a single storage
            transaction. If your library holds only untouched starter samples,
            the backup's samples take their place. Conflicting IDs are rejected.
            Your current preferences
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
            onClick={() => void holdsQuit((async () => {
              const mine = (restoring.current = {});
              try {
                const incoming =
                  storageMode() === "v1"
                    ? await inlineMedia(restore.workspace, restore.blobs)
                    : restore.workspace;
                // Media first: it is content-addressed, so an interrupted restore leaves only unused files.
                if (storageMode() === "v2") await putBlobs(restore.blobs);
                // Closed meanwhile, or pressed again: this one ends here, before it changes anything.
                if (restoring.current !== mine) return;
                restoring.current = undefined;
                if (mutateLatest((current) => merge(restoreDestination(current, incoming), incoming, {
                  settings: restoreSettings,
                })) === undefined) throw new Error(readOnly ? READS_ONLY : "Not restored. Nothing was changed.");
                sRestore(null);
                sRestoreSettings(false);
                resumeLockedTest(incoming);
                notify(
                  "Backup imported into your workspace. Watch for the saved status before closing.",
                );
              } catch (e) {
                notify((e as Error).message);
              }
            })())}
          >
            Restore validated backup
          </button>
        </Modal>
      )}
    </div>
  );
}
