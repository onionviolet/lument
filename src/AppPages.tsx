// Page bodies for the biggest branches of App's page switch (home, sources, courses, quiz, ai, stats).
// App.tsx owns all state and handlers and passes them in unchanged. Where a page
// is chosen: `renderPage()` in App.tsx, a switch on `page`. The page ids are the
// `Page` union in model.ts; routes.ts maps them to labels and URL hashes.
// They live here only to keep App.tsx short.
import type { ComponentProps, Dispatch, SetStateAction } from "react";
import type { OpenSource } from "./reading-intake";
import { decideReadingImport } from "./reading-intake";
import { ReadingReview } from "./ReadingReview";
import { lazy } from "react";
import type { SavedStudyFile } from "./study-files";
import { newFolderFiles } from "./folder-notice";
import type { FolderImport } from "./StudyFiles";
import type { Navigation, NavigationPreferences } from "./course-workspace";
import type { ReaderState } from "./FolderReader";
import { activeTest, type QuestionSource } from "./assessment";
import type { useWorkspace } from "./useWorkspace";
import { CourseGuide, hasCourseGuide } from "./StudyGuides";
import { newSet, newCard, type Workspace, type SetData, type Course, type Note, type Session, type Page, type Mode, type ContextItem, type AIAction } from "./model";
import { Sources, CourseHome, Courses, ActivityPage, QuizHub, AIWorkspace } from "./pages";
import Today from "./TodayPage";
import { requestProfileEdit } from "./ExamProfiles";
import { readQuizHubSetup, writeQuizHubSetup } from "./quiz-hub-setup";
import { readSetMode } from "./study-mode";

const StudyFiles = lazy(() => import("./StudyFiles").then((module) => ({ default: module.StudyFiles })));
const SavedStudyFileView = lazy(() => import("./StudyFiles").then((module) => ({ default: module.SavedStudyFileView })));

type Workspaceish = ReturnType<typeof useWorkspace>;
type Setter<T> = Dispatch<SetStateAction<T>>;

export type HomePageProps = {
  w: Workspace;
  statsNow: number;
  openSource: OpenSource;
  openNote: (note: Note) => void;
  allowed: () => boolean;
  openCourseTab: (course: Course, tab: string) => void;
  markReading: (course: string, assignment: string, done: boolean) => void;
  resumeStudy: (s: Session) => void;
  openQuizRun: (runId?: string, itemId?: string, origin?: "stats") => void;
  startReview: (from: "home" | "stats" | undefined, setId?: string) => void;
  startQuestionReview: () => void;
  startMixedQuestions: () => void;
  resumeLesson?: ComponentProps<typeof Today>["resumeLesson"];
  openPage: (p: Page) => void;
  beginCapture: (reading?: boolean) => void;
  openGuideAt: (guide: { id: string; courseId?: string }, block?: string) => void;
  folderNotices: Record<string, ReturnType<typeof newFolderFiles>>;
  openCourse: (course?: string) => void;
  go: (p: Page) => void;
  openBoard: (id?: string) => void;
  practice: (m: Mode, setId?: string) => void;
};

export type QuizPageProps = {
  w: Workspace;
  record: Workspaceish["record"];
  openSource: OpenSource;
  readQuizCitation: ComponentProps<typeof QuizHub>["readCitation"];
  quizRunId: string | undefined;
  quizItemId: string | undefined;
  quizOrigin: Navigation["quizOrigin"];
  openQuizRun: (runId?: string, itemId?: string, origin?: "stats") => void;
  go: (p: Page) => void;
  setCollectionId: Setter<string>;
  setQuestionSeed: Setter<QuestionSource | undefined>;
  openCourse: (course?: string) => void;
  setNavigation: Setter<NavigationPreferences>;
  sScope: Setter<string>;
  notify: (message: string) => void;
  setAISeed: Setter<ContextItem[]>;
  setAIChapter: Setter<string>;
  setAIObjective: Setter<string>;
  setAIBatch: Setter<string>;
  setAIFormat: Setter<string>;
  setAITarget: Setter<"course" | "nremt-emt">;
  setAIArtifact: Setter<string>;
  withAI: (run: () => void) => void;
};

export type AIPageProps = {
  w: Workspace;
  mutate: Workspaceish["mutate"];
  update: Workspaceish["update"];
  openSource: OpenSource;
  openCourse: (course?: string) => void;
  go: (p: Page) => void;
  ss: Setter<string>;
  aiSeed: ContextItem[];
  aiArtifact: string;
  aiChapter: string;
  aiObjective: string;
  aiBatch: string;
  aiFormat: string;
  aiTarget: "course" | "nremt-emt";
  aiAction: AIAction | undefined;
  withAI: (run: () => void) => void;
};

export type SourcesPageProps = {
  w: Workspace;
  studyFileId: string | undefined;
  studyFileRevisionId: string | undefined;
  setStudyFileId: Setter<string | undefined>;
  openSource: OpenSource;
  act: Workspaceish["act"];
  mutateLatest: Workspaceish["mutateLatest"];
  external: Workspaceish["external"];
  openSet: (s: SetData) => void;
  courseId: string | undefined;
  openStudyFile: (file: SavedStudyFile) => void;
  folderImport: FolderImport | undefined;
  setFolderImport: Setter<FolderImport | undefined>;
  sourceId: string | undefined;
  noteId: string | undefined;
  setNoteId: Setter<string | undefined>;
  quizRunId: string | undefined;
  quizItemId: string | undefined;
  quizOrigin: Navigation["quizOrigin"];
  assignmentId: string | undefined;
  sourceRevision: string | undefined;
  sourcePage: number | undefined;
  setSourcePage: Setter<number | undefined>;
  allowed: () => boolean;
  openQuizRun: (runId?: string, itemId?: string, origin?: "stats") => void;
  restorePosition: (n?: Navigation) => void;
  openCourseTab: (course: Course, tab: string) => void;
  beginCapture: (reading?: boolean) => void;
  markReading: (course: string, assignment: string, done: boolean) => void;
  assist: ComponentProps<typeof Sources>["assist"];
  setQuestionSeed: Setter<QuestionSource | undefined>;
  setCollectionId: Setter<string>;
  go: (p: Page) => void;
  notify: (message: string, undoes?: number) => void;
  sendToBoard: ComponentProps<typeof Sources>["sendToBoard"];
  goOver: ComponentProps<typeof Sources>["goOver"];
  ss: Setter<string>;
};

export type CoursesPageProps = {
  w: Workspace;
  courseId: string | undefined;
  quizRunId: string | undefined;
  quizItemId: string | undefined;
  guideId: string | undefined;
  guideBlock: string | undefined;
  navigation: NavigationPreferences;
  setNavigation: Setter<NavigationPreferences>;
  setGuideId: Setter<string | undefined>;
  setGuideBlock: Setter<string | undefined>;
  setQuizRunId: Setter<string | undefined>;
  setQuizItemId: Setter<string | undefined>;
  act: Workspaceish["act"];
  mutate: Workspaceish["mutate"];
  record: Workspaceish["record"];
  toggleCoursePin: (course: Course) => void;
  openSource: OpenSource;
  readQuizCitation: ComponentProps<typeof CourseHome>["readCitation"];
  openNote: (note: Note) => void;
  beginCapture: (reading?: boolean) => void;
  setCourseSet: (courseId: string, setId: string, linked: boolean) => void;
  readerState: ReaderState;
  setCourseLessonFolder: (courseId: string, folder: string) => void;
  openCourseLessons: (courseId: string, folder: string) => Promise<void>;
  openPage: (p: Page) => void;
  folderNotices: Record<string, ReturnType<typeof newFolderFiles>>;
  importFolderFile: (courseId: string, name: string) => void;
  dismissFolderNotice: (courseId: string, name: string) => void;
  deleteCourse: (course: Course) => Promise<void>;
  setAISeed: Setter<ContextItem[]>;
  setAIChapter: Setter<string>;
  setAIObjective: Setter<string>;
  setAIBatch: Setter<string>;
  setAIFormat: Setter<string>;
  setAITarget: Setter<"course" | "nremt-emt">;
  setAIArtifact: Setter<string>;
  withAI: (run: () => void) => void;
  go: (p: Page) => void;
  practice: (m: Mode, setId?: string) => void;
  ss: Setter<string>;
  resumeStudy: (s: Session) => void;
  allowed: () => boolean;
  markReading: (course: string, assignment: string, done: boolean) => void;
  openQuizRun: (runId?: string, itemId?: string, origin?: "stats") => void;
  startReview: (from: "home" | "stats" | undefined, setId?: string) => void;
  openGuideAt: (guide: { id: string; courseId?: string }, block?: string) => void;
  setCollectionId: Setter<string>;
  setQuestionSeed: Setter<QuestionSource | undefined>;
  openStudyFile: (file: SavedStudyFile) => void;
  openCourse: (course?: string) => void;
  assist: ComponentProps<typeof Sources>["assist"];
};

type ActivityProps = ComponentProps<typeof ActivityPage>;
export type StatsPageProps = {
  w: Workspace;
  openQuizRun: (runId?: string, itemId?: string, origin?: "stats") => void;
  allAttempts: ActivityProps["allAttempts"];
  checked: ActivityProps["checked"];
  correct: ActivityProps["correct"];
  known: ActivityProps["known"];
  due: ActivityProps["due"];
  reviews: ActivityProps["reviews"];
  activeCards: ActivityProps["activeCards"];
  resumeStudy: (s: Session) => void;
  go: (p: Page) => void;
  startReview: (from: "home" | "stats" | undefined, setId?: string) => void;
  allowed: () => boolean;
  ss: Setter<string>;
  openSource: OpenSource;
  openNote: (note: Note) => void;
  openBoard: (id?: string) => void;
  openCourse: (course?: string) => void;
  openGuideAt: (guide: { id: string; courseId?: string }, block?: string) => void;
};

export function SourcesPage(p: SourcesPageProps) {
  const {
    w,
    studyFileId,
    studyFileRevisionId,
    setStudyFileId,
    openSource,
    act,
    mutateLatest,
    external,
    openSet,
    courseId,
    openStudyFile,
    folderImport,
    setFolderImport,
    sourceId,
    noteId,
    setNoteId,
    quizRunId,
    quizItemId,
    quizOrigin,
    assignmentId,
    sourceRevision,
    sourcePage,
    setSourcePage,
    allowed,
    openQuizRun,
    restorePosition,
    openCourseTab,
    beginCapture,
    markReading,
    assist,
    setQuestionSeed,
    setCollectionId,
    go,
    notify,
    ss,
  } = p;
  return (
    <>
    {studyFileId && w.studyFiles?.find((file) => file.id === studyFileId) ? (
      <SavedStudyFileView open={openStudyFile}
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
    {!sourceId && !noteId && <StudyFiles key={`files:${courseId ?? ""}`} w={w} initialCourseId={courseId} change={external} open={openStudyFile} read={openSource} folderImport={folderImport} folderImportDone={() => setFolderImport(undefined)} />}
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
      key={JSON.stringify(["sources", courseId, sourceId, sourceRevision, assignmentId, noteId])}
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
      sendToBoard={p.sendToBoard}
      goOver={p.goOver}
      selected={sourceId}
      act={act}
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
        act((current) => ({
          ...current,
          sets: [...current.sets, s],
          notes: current.notes.some((x) => x.id === n.id) ? current.notes : [...current.notes, n],
        }), { undo: "separate" });
        ss(s.id);
        go("editor");
      }}
    />
    </>}
    </>
  );
}

export function CoursesPage(p: CoursesPageProps) {
  const {
    w,
    courseId,
    quizRunId,
    quizItemId,
    guideId,
    guideBlock,
    navigation,
    setNavigation,
    setGuideId,
    setGuideBlock,
    setQuizRunId,
    setQuizItemId,
    act,
    mutate,
    record,
    toggleCoursePin,
    openSource,
    readQuizCitation,
    openNote,
    beginCapture,
    setCourseSet,
    readerState,
    setCourseLessonFolder,
    openCourseLessons,
    openPage,
    folderNotices,
    importFolderFile,
    dismissFolderNotice,
    deleteCourse,
    setAISeed,
    setAIChapter,
    setAIObjective,
    setAIBatch,
    setAIFormat,
    setAITarget,
    setAIArtifact,
    withAI,
    go,
    practice,
    ss,
    resumeStudy,
    allowed,
    markReading,
    openQuizRun,
    startReview,
    openGuideAt,
    setCollectionId,
    setQuestionSeed,
    openStudyFile,
    openCourse,
    assist,
  } = p;
  return (
    courseId && w.courses.find((c) => c.id === courseId) ? (
      <CourseHome
        key={courseId}
        act={act}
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
        generatePractice={(source, objective) => withAI(() => {
          setAISeed([source]);
          setAIChapter("");
          setAIObjective(objective);
          setAIBatch(""); setAIFormat("both"); setAITarget("course");
          setAIArtifact("");
          go("ai");
        })}
        generateIntake={(sources, request, format, target) => withAI(() => {
          setAISeed(sources); setAIChapter(""); setAIObjective("");
          setAIBatch(request); setAIFormat(format); setAITarget(target);
          setAIArtifact(""); go("ai");
        })}
        study={(s) => practice(readSetMode(s.id), s.id)}
        openSet={(s) => { ss(s.id); go("set"); }}
        next={{ enabled: allowed(), markRead: markReading, resumeStudy, resumeQuiz: openQuizRun, read: openSource, practice: (id) => practice(readSetMode(id), id), review: (id) => startReview(undefined, id), openGuide: openGuideAt }}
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
          act={act}
          w={w}
          selected={courseId}
          assist={assist}
          change={(next) => {
            // Recorded course evidence must not be erased by an earlier snapshot.
            return next.evidence !== w.evidence ? record(next) : mutate(next);
          }}
          open={openCourse}
          read={openSource}
          study={(setId) => practice(readSetMode(setId), setId)}
        />
      </CourseHome>
    ) : (
      <Courses
        act={act}
        w={w}
        selected={courseId}
        assist={assist}
        change={(next) => {
          // Recorded course evidence must not be erased by an earlier snapshot.
          return next.evidence !== w.evidence ? record(next) : mutate(next);
        }}
        open={openCourse}
        read={openSource}
        study={(setId) => practice(readSetMode(setId), setId)}
      />
    )
  );
}

export function StatsPage(p: StatsPageProps) {
  const {
    w,
    openQuizRun,
    allAttempts,
    checked,
    correct,
    known,
    due,
    reviews,
    activeCards,
    resumeStudy,
    go,
    startReview,
    allowed,
    ss,
    openSource,
    openGuideAt,
    openNote,
    openBoard,
    openCourse,
  } = p;
  return (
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
      openDone={(at) => {
        if (!allowed()) return;
        if (at.kind === "cards") resumeStudy(w.sessions.find((s) => s.id === at.sessionId)!);
        if (at.kind === "quiz") openQuizRun(at.runId, undefined, "stats");
        if (at.kind === "guide") openGuideAt(at.guide);
        if (at.kind === "notes") openNote(w.notes.find((n) => n.id === at.noteId)!);
        if (at.kind === "board") openBoard(at.boardId);
        if (at.kind === "course") openCourse(at.courseId);
      }}
    />
  );
}

export function HomePage(p: HomePageProps) {
  const {
    w,
    statsNow,
    openSource,
    openNote,
    allowed,
    openCourseTab,
    markReading,
    resumeStudy,
    openQuizRun,
    startReview,
    startQuestionReview,
    startMixedQuestions,
    resumeLesson,
    openBoard,
    openPage,
    beginCapture,
    openGuideAt,
    folderNotices,
    openCourse,
    go,
  } = p;
  return (
    <Today w={w} now={statsNow} read={openSource} openNote={openNote} enabled={allowed()}
      openSchedule={(course) => openCourseTab(course, "Readings")}
      markRead={markReading} openBoard={openBoard}
      resumeStudy={resumeStudy} resumeQuiz={openQuizRun}
      review={(setId) => startReview("home", setId)}
      reviewQuestions={startQuestionReview}
      resumeLesson={resumeLesson} openLibrary={() => openPage("sources")} openFileStudy={() => openPage("file-study")}
      openPracticeQuestions={() => openPage("quiz")} startMixedQuestions={startMixedQuestions}
      browse={() => openPage("sets")} add={() => beginCapture()} openGuide={openGuideAt} practice={(setId) => p.practice(readSetMode(setId), setId)}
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
  );
}

export function QuizPage(p: QuizPageProps) {
  const {
    w,
    record,
    openSource,
    readQuizCitation,
    quizRunId,
    quizItemId,
    quizOrigin,
    openQuizRun,
    go,
    setCollectionId,
    setQuestionSeed,
    openCourse,
    setNavigation,
    sScope,
    notify,
    setAISeed,
    setAIChapter,
    setAIObjective,
    setAIBatch,
    setAIFormat,
    setAITarget,
    setAIArtifact,
    withAI,
  } = p;
  return (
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
      generateChapter={(chapter, source, objective) => withAI(() => {
        setAISeed([source]);
        setAIChapter(String(chapter));
        setAIObjective(objective || "");
        setAIBatch(""); setAIFormat("both"); setAITarget("course");
        setAIArtifact("");
        go("ai");
      })}
    />
  );
}

export function AIPage(p: AIPageProps) {
  const {
    w,
    mutate,
    update,
    openSource,
    openCourse,
    go,
    ss,
    aiSeed,
    aiArtifact,
    aiChapter,
    aiObjective,
    aiBatch,
    aiFormat,
    aiTarget,
    aiAction,
    withAI,
  } = p;
  return (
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
      withAI={withAI}
    />
  );
}
