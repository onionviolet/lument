import { holdsQuit } from "./slow-jobs";
import { assignmentKey, readingRanges, type OpenSource } from "./reading-intake";
import { peeks } from "./today";
import { dismissOnOutside } from "./dismiss-details";
import PassageBox from "./PassageBox";
import { noteOn, pick, titleFor, useMarks, type Passage } from "./reading-passage";
import { hiddenIn, hideInReading } from "./board/questions";
import { boardsFor } from "./board/send";
import { askConfirm } from "./confirm";
import { NoteLibrary } from "./NoteLibrary";
import { TRASH_DAYS, trashNotes } from "./trash";
import { readPdfResume, writePdfResume, type PdfView } from "./pdf-resume";
import {
  assignedPdfPages,
  assignedReadingPosition,
  localClassDate,
} from "./reading-schedule";
import { InteractiveExample } from "./InteractiveExample";
import { compareFolder, type FolderCompare } from "./vault-folder";
import { ChineseReader } from "./ChineseReader";
import { PdfOriginal } from "./PdfOriginal";
import { useReaderZoom } from "./reader-zoom";
import { PanelResize, usePanelWidth } from "./PanelResize";
import { AnnotatedText } from "./ReadingAnnotations";
import {
  belongsToCourse,
  courseResources,
  linkNoteToCourse,
  unlinkNoteFromCourse,
  organizedNotes,
  noteSummary,
  noteText,
  type NoteFilter,
} from "./course-workspace";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { frameTop } from "./frame/scroll";
import { Plus, ArrowLeft, BookOpen, FileText, Save } from "lucide-react";
import {
  type Workspace,
  type AIAction,
  type ContextItem,
  type Source,
  type Note,
  type Course,
  type Activity,
  type DocumentExtraction,
  id,
  newSet,
} from "./model";
import { Rich, Modal, Empty, date, MediaImage } from "./ui";
import { passageRange } from "./passage-range";
import { numeric } from "./engine";
import { download } from "./storage";
import { getBlob, storeMedia } from "./db";
import { addRevision, addSource, editSource, saveNote, sourceFrom } from "./library-actions";
import type { Act } from "./useWorkspace";
import { isRef, refHash } from "./media";
import { readSourceFile, type ImportedDocument } from "./documents";
import { sourceFileAccept, supportedSourceFile } from "./document-contract";
import { backlinks, resolveWikilinks, tagsOf, withHistory } from "./note-links";
export function Sources({
  w,
  selected,
  initialRevision,
  initialAssignmentId,
  initialPage,
  quizCitation,
  initialNoteId,
  activeCourseId,
  onReadingSchedule,
  onMarkReading,
  onReturnToQuiz,
  onAddCourseSource,
  onPageChange,
  onNoteClose,
  act,
  open,
  notify,
  createCards,
  assist,
  createQuestions,
  sendToBoard,
  goOver,
}: {
  w: Workspace;
  selected?: string;
  initialRevision?: string;
  initialAssignmentId?: string;
  initialPage?: number;
  quizCitation?: import("./assessment").QuestionSource;
  initialNoteId?: string;
  activeCourseId?: string;
  onReadingSchedule?: () => void;
  onMarkReading?: (courseId: string, assignmentId: string, done: boolean) => void;
  onReturnToQuiz?: () => void;
  onAddCourseSource?: () => void;
  onPageChange?: (page: number) => void;
  onNoteClose?: () => void;
  /** Hands over one action, applied to the newest library. Gives back its Undo step, or nothing when it didn't fit. */
  act: Act;
  open: OpenSource;
  notify: (s: string, undoes?: number) => void;
  createCards: (n: Note) => void;
  createQuestions: (source: import("./assessment").QuestionSource) => void;
  assist: (context: ContextItem[], action?: AIAction, then?: () => void) => void;
  /** Opens a reading on a board: the one named, or a new one. */
  sendToBoard: (source: string, revision: string, board?: string) => void;
  /** Starts on the questions made by hiding words in a reading. */
  goOver: (collection: string) => void;
}) {
  const [adding, sa] = useState(false),
    [title, st] = useState(""),
    [text, sx] = useState(""),
    [location, sl] = useState(""),
    [note, sn] = useState<Note | null>(
      () => w.notes.find((n) => n.id === initialNoteId) || null,
    ),
    [inventory, si] = useState<File[]>([]),
    [folderCompare, setFolderCompare] = useState<FolderCompare | null>(null),
    [revision, sr] = useState(initialRevision || "");
  const [pageNumber, setPageNumber] = useState(initialPage || 1);
  const [readingSize, setReadingSize] = useState(() => {
    const saved =
      typeof localStorage === "undefined"
        ? 0
        : Number(localStorage.getItem("lumen.source-reader.size"));
    return saved >= 14 && saved <= 30 ? saved : 18;
  });
  const notesWidth = usePanelWidth(
    "lumen.source-reader.notes-width",
    280,
    180,
    430,
  );
  const [showNotes, setShowNotes] = useState(
    () =>
      typeof localStorage === "undefined" ||
      localStorage.getItem("lumen.source-reader.notes") !== "hidden",
  );
  const [pdfView, setPdfView] = useState<PdfView>(() => {
    const source = w.sources.find((item) => item.id === selected);
    const saved = source?.revisions.find(
      (item) => item.id === (initialRevision || source.current),
    );
    const pages = saved?.extraction?.pages;
    if (!activeCourseId || !source || !saved || !pages?.length) return "text";
    const resume = readPdfResume(
      activeCourseId,
      source.id,
      saved.id,
      pages.length,
      initialAssignmentId,
    );
    if (resume) return resume.view;
    const scheduled = w.courses
      .find((course) => course.id === activeCourseId)
      ?.readingSchedule?.some((day) =>
        day.items.some(
          (item) => item.kind === "source" && item.target === source.id,
        ),
      );
    return scheduled ? "original" : "text";
  });
  const [reading, setReading] = useState("");
  const [chineseReading, setChineseReading] = useState(false);
  const [notePreview, setNotePreview] = useState(false);
  const [noteChinese, setNoteChinese] = useState(false);
  const activeCourse = w.courses.find((course) => course.id === activeCourseId);
  const courseLibrary = activeCourse
    ? courseResources(w, activeCourse)
    : undefined;
  const librarySources = courseLibrary?.sources ?? w.sources;
  const libraryNotes = courseLibrary?.notes ?? w.notes;
  const [sourceQuery, setSourceQuery] = useState("");

  const [librarySection, setLibrarySection] = useState<"notes" | "sources">(
    activeCourse || (initialPage && !initialNoteId)
      ? "sources"
      : w.notes.length || !w.sources.length
        ? "notes"
        : "sources",
  );
  const [tagFilter, setTagFilter] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [noteQuery, setNoteQuery] = useState("");
  const [noteSort, setNoteSort] = useState<NoteFilter["sort"]>("updated");
  const [importError, setImportError] = useState("");
  const [pending, setPending] = useState<{
    file: ImportedDocument;
    existing?: Source;
    path?: string;
  } | null>(null);
  const importController = useRef<AbortController | null>(null);
  // The open note as it is stored. Saving compares with it, so an older copy never replaces newer words.
  const noteSeen = useRef<Note | undefined>(undefined);
  const addingNow = useRef(adding);
  addingNow.current = adding;
  const noteOpen = note?.id;
  useMemo(() => { noteSeen.current = w.notes.find((n) => n.id === noteOpen); }, [noteOpen]);
  useEffect(() => () => importController.current?.abort(), []);
  useEffect(() => setPageNumber(initialPage || 1), [initialPage]);
  const container = useRef<HTMLDivElement>(null), originalPages = useRef<HTMLDivElement>(null);
  const s = w.sources.find((s) => s.id === selected),
    r = s?.revisions.find((r) => r.id === (revision || s.current));
  const pdfPages = r?.extraction?.pages;
  const pdfPageIndex =
    pdfPages?.findIndex((p) => p.number === pageNumber) ?? -1;
  const showOriginal = !!pdfPages && pdfView === "original";
  const hasChinese = !showOriginal && !!r?.text && /[\u3400-\u9fff]/.test(r.text);
  const [focus, setFocus] = useState(false);
  // Focus view hides the app chrome around an open source. Escape leaves it.
  useEffect(() => {
    if (!focus || !s) return;
    document.body.dataset.sourceFocus = "";
    const leave = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setFocus(false);
    };
    window.addEventListener("keydown", leave);
    return () => {
      delete document.body.dataset.sourceFocus;
      window.removeEventListener("keydown", leave);
    };
  }, [focus, !!s]);
  useReaderZoom(
    container,
    (step) => adjustReadingSize(step ? step * 2 : 18 - readingSize),
    { enabled: !!s && !showOriginal },
  );
  const rememberPosition = () => {
    if (activeCourseId && s && r && pdfPageIndex >= 0) {
      writePdfResume(activeCourseId, s.id, r.id, {
        page: pageNumber,
        view: pdfView,
      });
      if (initialAssignmentId && inAssignment) {
        writePdfResume(activeCourseId, s.id, r.id, { page: pageNumber, view: pdfView }, initialAssignmentId);
      }
    }
  };
  const pageText = pdfPages?.find((p) => p.number === pageNumber)?.text;
  const sourceText = pdfPages ? (pageText ?? "") : (r?.text ?? "");
  const citation = quizCitation?.id === s?.id && quizCitation?.revision === r?.id ? quizCitation : undefined;
  const citationQuote = citation?.excerpt.trim() || "";
  const citationPage = pdfPages?.find((p) => p.number === citation?.page);
  const citationText = citation?.page && pdfPages ? citationPage?.text || "" : r?.text || "";
  const citationFound = !!citationQuote && citationText.includes(citationQuote);
  const citationRegion = useRef<HTMLElement>(null);
  // The frame leaves this much room at the right for the notes.
  useLayoutEffect(() => { document.documentElement.style.setProperty("--notes-width", notesWidth.width + "px"); }, [notesWidth.width]);
  const readingBar = useRef<HTMLDivElement>(null);
  const assignmentCard = useRef<HTMLElement>(null);
  const [cardPassed, setCardPassed] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  const citationSeen = useRef<typeof citation>(undefined);
  useEffect(() => {
    if (!citation) return;
    // Turning the Chinese reading aid on or off, or coming back from the original page, draws the text again. The passage is marked again and stays on screen.
    if (citationSeen.current !== citation) citationRegion.current?.scrollIntoView?.({ block: "center" });
    citationSeen.current = citation;
    // In a long reading the passage itself is further down. The text can take a moment to draw; moving the page yourself ends the wait.
    let frame = 0, tries = 0;
    const stop = () => cancelAnimationFrame(frame);
    const find = () => {
      const root = container.current;
      const mark = [...(root?.querySelectorAll<HTMLElement>(".reading-mark > button") ?? [])]
        .find((entry) => entry.textContent === citationQuote);
      const passage = mark ?? (root && passageRange(root, citationQuote, chineseReading));
      if (!passage) {
        if (tries++ < 120) frame = requestAnimationFrame(find);
        return;
      }
      if (passage instanceof Range && typeof Highlight === "function") CSS.highlights?.set("cited-passage", new Highlight(passage));
      const box = passage.getBoundingClientRect();
      const bar = frameTop() + (readingBar.current?.offsetHeight ?? 0);
      // In the middle when it fits, else from its first line, below the bar.
      if (box.top < bar || box.bottom > innerHeight)
        window.scrollBy({ top: box.top - Math.max(bar + 16, (innerHeight - box.height) / 2) });
    };
    // A photo has only stand-in words. The picture is what was cited.
    // The original page marks its own copy. Another page can hold the same words, so only the cited one is searched.
    if (citationFound && s?.kind !== "Image" && !showOriginal && (!citationPage || pageNumber === citation.page)) frame = requestAnimationFrame(find);
    const moves = ["wheel", "touchstart", "pointerdown", "keydown"];
    for (const move of moves) window.addEventListener(move, stop, { passive: true });
    return () => {
      stop();
      for (const move of moves) window.removeEventListener(move, stop);
      CSS.highlights?.delete("cited-passage");
    };
  }, [citation, chineseReading, showOriginal]);
  // In the bar that stays on screen, so it is in reach from a passage far down. A photo is all at the top.
  const returnToQuiz = onReturnToQuiz && (
    <button className="quiet" onClick={onReturnToQuiz}><ArrowLeft size={18} /> Return to quiz</button>
  );
  function jumpPdfPage(page: number) {
    setPageNumber(page);
    onPageChange?.(page);
  }
  /** What a selection covers, on the text or on the printed page under it. */
  function readPassage(range: Range): Passage | undefined {
    if (!r) return undefined;
    if (!showOriginal) return container.current ? pick(container.current, range, sourceText, !!r.extraction, pdfPages ? pageNumber : undefined) : undefined;
    const start = range.startContainer, page = (start instanceof Element ? start : start.parentElement)?.closest<HTMLElement>(".page"), number = Number(page?.dataset.pageNumber);
    const layer = page?.querySelector(".textLayer"), saved = pdfPages?.find((p) => p.number === number)?.text;
    return layer && saved ? pick(layer, range, saved, true, number) : undefined;
  }
  function keepWords(text: string, passage: Passage) {
    if (!s || !r) return false;
    const made = noteOn(s, r.id, passage, text, activeCourse), step = act(saveNote(made, undefined), { undo: "separate" });
    if (step !== undefined) notify(text ? "Note kept beside the reading." : "Highlighted.", step);
    return step !== undefined;
  }
  function hidePassage({ hide, page }: Passage) {
    if (!s || !r || !hide) return;
    const step = act((lib) => hideInReading(lib, lib.sources.find((x) => x.id === s.id)!, r.id, hide, page), { undo: "separate" });
    if (step !== undefined) notify("Hidden. You'll be asked for these words when you go over this reading.", step);
  }
  const passageActions = (passage: Passage) => [
    { label: "Highlight", run: () => void keepWords("", passage) },
    ...(passage.hide ? [{ label: "Hide it", tip: "Makes a question: the sentence with these words left out", run: () => hidePassage(passage) }] : []),
    { label: "Make questions", tip: "Write your own questions about these words", run: () => createQuestions({ id: s!.id, revision: r!.id, title: s!.title, excerpt: passage.excerpt, ...(passage.page ? { page: passage.page } : {}) }) },
    ...(w.preferences.aiEnabled ? [{ label: "Ask AI", run: () => openSourceAssistance(undefined, passage.quote, passage.page) }] : []),
  ];
  function openSourceAssistance(action?: AIAction, words = "", page = pageNumber) {
    if (!s || !r) return;
    assist(
      [
        {
          kind: "source",
          id: s.id,
          title: s.title + (pdfPages ? ` · page ${page}` : ""),
          text: (words || sourceText).slice(0, 6000),
          revision: r.id,
          ...(pdfPages ? { sourcePage: page } : {}),
        },
      ],
      action,
    );
  }
  function adjustReadingSize(delta: number) {
    const next = Math.max(14, Math.min(30, readingSize + delta));
    setReadingSize(next);
    localStorage.setItem("lumen.source-reader.size", String(next));
  }
  function addText(
    t: string,
    name: string,
    original = t,
    modified = Date.now(),
    existing?: Source,
    selectedPath?: string,
    extraction?: DocumentExtraction,
    documentTitle?: string,
    documentAuthor?: string,
  ) {
    const source = sourceFrom({ text: t, name, modified, extraction, title: documentTitle, author: documentAuthor }, original, selectedPath || location);
    // The file took time to read, so this joins the newest library, at once.
    if (act(existing ? addRevision(existing.id, source.kind, source.revisions[0]) : addSource(source), { undo: "separate", now: true }) === undefined) return;
    // Someone who started on another source meanwhile keeps their place and their words.
    if (selectedPath !== undefined && addingNow.current) { notify(`“${existing?.title ?? source.title}” was added.`); return; }
    sa(false);
    st("");
    sx("");
    sr("");
    setPageNumber(1);
    open(existing?.id ?? source.id);
  }
  function cancelImport() {
    importController.current?.abort();
    importController.current = null;
    setReading("");
    setPending(null);
  }
  const ingest = (f: File, existing?: Source) => holdsQuit(bringIn(f, existing));
  async function bringIn(f: File, existing?: Source) {
    cancelImport();
    sa(false);
    setImportError("");
    const controller = new AbortController();
    importController.current = controller;
    try {
      const file = await readSourceFile(f, controller.signal, setReading);
      if (controller.signal.aborted) return;
      // Exact original bytes go to the media store; the revision keeps a ref.
      file.original = await storeMedia(file.original);
      // Leaving the page cancels an import, also while its file is being stored.
      if (controller.signal.aborted) return;
      setReading("");
      if (file.extraction)
        setPending({ file, existing, path: f.webkitRelativePath });
      else
        addText(
          file.text,
          file.name,
          file.original,
          file.modified,
          existing,
          f.webkitRelativePath,
        );
    } catch (e) {
      if (!controller.signal.aborted) {
        const message = (e as Error).message;
        setImportError(message);
        setReading("");
        notify(message);
      }
    }
  }
  function closeNote() {
    sn(null);
    setNotePreview(false);
    onNoteClose?.();
  }
  function keepNote(n: Note, snapshot = false) {
    const saved = withHistory(
      noteSeen.current,
      { ...n, updated: Date.now() },
      snapshot,
    );
    // The words stay in the editor either way. When they can't be saved, a message says why.
    sn(saved);
    if (act(saveNote(saved, noteSeen.current)) !== undefined) noteSeen.current = saved;
  }
  function newNote(excerpt = "") {
    const course = activeCourse ?? w.courses.find((c) => c.id === courseFilter);
    const draft: Note = {
      id: id(),
      title: s ? "Notes · " + s.title : "Untitled note",
      body: "",
      sourceId: s?.id,
      sourceRevision: r?.id,
      ...(pdfPageIndex >= 0 ? { sourcePage: pageNumber } : {}),
      excerpt,
      created: Date.now(),
      updated: Date.now(),
      authorship: "learner",
      reviewed: true,
    };
    sn(course ? linkNoteToCourse(draft, course) : draft);
    setNotePreview(false);
  }
  const notes = w.notes.filter((n) => !selected || n.sourceId === selected);
  const currentNotes = notes.filter(
    (n) =>
      (!n.sourceRevision || n.sourceRevision === r?.id) &&
      (!pdfPages || !n.sourcePage || n.sourcePage === pageNumber),
  );
  const otherNotes = notes.filter((n) => !currentNotes.includes(n));
  const pageNotes = pdfPages
    ? currentNotes.filter((n) => n.sourcePage)
    : currentNotes;
  const documentNotes = pdfPages
    ? currentNotes.filter((n) => !n.sourcePage)
    : [];
  const onBoards = s ? boardsFor(w, s.id) : [];
  const hiddenHere = (s && w.questionCollections?.find((c) => c.id === hiddenIn(s.id))?.items) || [];
  useMarks(showOriginal ? originalPages : container, notes.filter((n) => n.reviewed && n.excerpt && r && n.sourceRevision === r.id && (showOriginal ? n.sourcePage : !pdfPages || !n.sourcePage || n.sourcePage === pageNumber)), showOriginal, [r?.id, showOriginal, pageNumber, chineseReading].join());
  const inlineAnnotations = currentNotes.flatMap((n) => {
    if (
      !n.reviewed ||
      !n.excerpt ||
      !r ||
      n.sourceRevision !== r.id ||
      (pdfPages && n.sourcePage !== pageNumber)
    )
      return [];
    const detail = noteSummary({ ...n, excerpt: undefined }, 600);
    return detail ? [{ quote: n.excerpt, detail }] : [];
  }).concat(citationQuote && (!pdfPages || citation?.page === pageNumber)
    ? [{ quote: citationQuote, detail: "Cited passage from the saved quiz question." }]
    : []);
  function sourceNoteCard(n: Note) {
    return (
      <details className="source-note-entry" key={n.id} open>
        <summary>
          <span>{n.title}</span>
          {n.sourcePage && <small>PDF p. {n.sourcePage}</small>}
        </summary>
        <div className="source-note-content">
          {n.authorship === "AI draft" && (
            <small className="muted">
              {n.reviewed ? "AI · reviewed" : "AI · unreviewed"}
            </small>
          )}
          {n.sourceRevision && n.sourceRevision !== r?.id && (
            <p className="muted small">Saved on another revision</p>
          )}
          {n.excerpt && (n.title !== titleFor(n.excerpt) || n.title.endsWith("…”")) && <blockquote>{n.excerpt}</blockquote>}
          {n.body && <Rich text={n.body} />}
          <button className="quiet" onClick={() => sn(n)}>
            Open note
          </button>
          {n.excerpt && !noteText(n) && <button className="quiet" onClick={() => { const step = act((lib) => trashNotes(lib, [n.id]), { undo: "separate" }); if (step !== undefined) notify("Highlight removed.", step); }}>Remove</button>}
        </div>
      </details>
    );
  }
  const assignments = s
    ? w.courses
        .filter((course) => !activeCourseId || course.id === activeCourseId)
        .flatMap((course) =>
          (course.readingSchedule ?? []).flatMap((day) =>
            day.items
              .filter((item) => item.kind === "source" && item.target === s.id)
              .map((item) => ({ course, day, item, id: assignmentKey(day, item) })),
          ),
        )
    : [];
  const totalPdfPages = pdfPages?.length ?? 0;
  const today = localClassDate();
  const positionableAssignments = assignments
    .flatMap((entry) => {
      if ((entry.item.revision ?? s?.current) !== r?.id) return [];
      const ranges = readingRanges(entry.item, totalPdfPages);
      return ranges ? [{ ...entry, ranges }] : [];
    })
    .sort((a, b) =>
      Number(b.day.date === today) - Number(a.day.date === today) ||
      b.day.date.localeCompare(a.day.date),
    );
  const focusedAssignment =
    positionableAssignments.find((entry) => entry.id === initialAssignmentId) ?? positionableAssignments[0];
  const readingPosition =
    focusedAssignment && assignedReadingPosition(focusedAssignment.ranges, pageNumber);
  // Instructions such as "pp. 2-6" or "All" name no PDF pages, so no page can be outside them and the last one open is kept.
  const unranged = assignments.some(({ id, item }) => id === initialAssignmentId &&
    (item.revision ?? s?.current) === r?.id && !readingRanges(item, totalPdfPages));
  const inAssignment = unranged || (!!readingPosition?.currentAssigned && focusedAssignment?.id === initialAssignmentId);
  useEffect(rememberPosition, [activeCourseId, s?.id, r?.id, pdfPageIndex, pageNumber, pdfView, initialAssignmentId, inAssignment]);
  // Once the card has scrolled away, the bar that stays on screen shrinks to a row with what the reading needs. On a visit from a quiz
  // and in Focus view it stays whole: that is where Return to quiz and Exit focus are.
  const hasCard = !!focusedAssignment;
  useEffect(() => {
    const card = assignmentCard.current;
    if (!card || focus || typeof IntersectionObserver !== "function") return setCardPassed(false);
    const watch = new IntersectionObserver(([entry]) => {
      const bar = readingBar.current;
      // The row keeps the room the whole bar had, so the page below doesn't move.
      if (bar && !bar.dataset.slim) setBarHeight(bar.offsetHeight);
      setCardPassed(!entry.isIntersecting);
      // Below the window counts as seen, so a jump from above the card straight past it is noticed too.
    }, { rootMargin: `-${Math.round(frameTop())}px 0px 1000000px 0px` });
    watch.observe(card);
    return () => watch.disconnect();
  }, [hasCard, focus, s?.id, r?.id]);
  const slimBar = cardPassed && hasCard && !focus && !onReturnToQuiz;
  const markReading = focusedAssignment && focusedAssignment.id === initialAssignmentId && onMarkReading && (
    <label className="check">
      <input type="checkbox" checked={!!focusedAssignment.item.done}
        onChange={(e) => onMarkReading(focusedAssignment.course.id, focusedAssignment.id, e.target.checked)} />
      Mark assignment read
    </label>
  );
  const allTags = [
    ...new Set(
      (selected ? notes : libraryNotes).flatMap((n) => tagsOf(n.body)),
    ),
  ].sort();
  const sourceTerm = sourceQuery.trim().toLowerCase();
  const shownSources = librarySources.filter((source) =>
    `${source.title} ${source.author} ${source.location}`
      .toLowerCase()
      .includes(sourceTerm),
  );
  // List-level organizing changes membership links only, so it leaves `updated` alone.
  function organize(fn: (notes: Note[]) => Note[]) {
    act((current) => ({ ...current, notes: fn(current.notes) }), { undo: "separate" });
  }
  async function removeNotes(chosen: Note[]) {
    if (!chosen.length) return;
    const one = chosen.length === 1;
    if (
      !(await askConfirm(
        one
          ? `Delete “${chosen[0].title}”? It stays in Recently deleted for ${TRASH_DAYS} days.`
          : `Delete ${chosen.length} notes? They stay in Recently deleted for ${TRASH_DAYS} days.`,
        { title: one ? "Delete note" : "Delete notes", confirmLabel: one ? "Delete note" : `Delete ${chosen.length} notes`, danger: true },
      ))
    )
      return;
    const ids = chosen.map((x) => x.id);
    if (act((current) => trashNotes(current, ids), { undo: "separate" }) === undefined) return;
    if (note && ids.includes(note.id)) closeNote();
    notify(`${one ? "Note" : chosen.length + " notes"} moved to Recently deleted.`);
  }
  const noteNames = (chosen: Note[]) => (chosen.length === 1 ? `“${chosen[0].title}”` : `${chosen.length} notes`);
  function addNotesToCourse(chosen: Note[], c: Course) {
    const adding = chosen.filter((n) => !belongsToCourse(n, c));
    if (!adding.length) return notify(`${chosen.length === 1 ? noteNames(chosen) + " is" : "These notes are"} already in ${c.title}.`);
    const ids = adding.map((n) => n.id);
    organize((current) => current.map((x) => (ids.includes(x.id) ? linkNoteToCourse(x, c) : x)));
    notify(`Added ${noteNames(adding)} to ${c.title}.`);
  }
  const shownNotes = organizedNotes(w, {
    courseId: activeCourse?.id ?? courseFilter,
    query: noteQuery,
    tag: tagFilter,
    sort: noteSort,
  });
  return (
    <>
      <div className="row between page-top" data-reading={s ? "" : undefined}>
        <div>
          <h1>
            {s
              ? s.title
              : activeCourse
                ? `${activeCourse.title} · Sources & notes`
                : "Sources & notes"}
          </h1>
        </div>
        <div className="row">
          {!s && <button onClick={() => newNote()}>New note</button>}
          {!s && onReadingSchedule && (
            <button onClick={onReadingSchedule}>Reading schedule</button>
          )}
          {!s && <button
            className="primary"
            onClick={() => (onAddCourseSource ? onAddCourseSource() : sa(true))}
          >
            <Plus size={16} />
            Add source
          </button>}
        </div>
      </div>
      {reading && (
        <div className="panel" role="status" aria-live="polite">
          <p>{reading}</p>
          <button onClick={cancelImport}>Cancel document reading</button>
        </div>
      )}
      {importError && (
        <p className="warning" role="alert">
          {importError}
        </p>
      )}
      {s ? (
        <>
          {s.kind === "Image" && returnToQuiz}
          {assignments.length > 0 && (
            <section
              className="panel source-assignment"
              aria-label="Required reading"
            >
              <h2>Required reading</h2>
              {assignments.map(({ course, day, item }, index) => {
                const amount =
                  (item.revision ?? s.current) === r?.id
                    ? assignedPdfPages(item.scope, pdfPages?.length ?? 0)
                    : undefined;
                const instructions = amount?.ranges.length
                  ? item.scope.split(/\bPDF\s+pp?\./i)[0].replace(/[·\s]+$/, "")
                  : item.scope;
                const [scope, excluded] = instructions.split(
                  /(?:^|\s)Skip\s+/i,
                  2,
                );
                const printedRanges =
                  /^Printed pp?\.\s*([\d,–—\-\s]+(?:and[\d,–—\-\s]+)*)\.?$/i
                    .exec(scope.trim())?.[1]
                    .split(/\s*,\s*|\s+and\s+/i)
                    .map((range) => range.replace(/^and\s+/i, "").trim())
                    .filter(Boolean);
                const date = day.date
                  ? new Intl.DateTimeFormat(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    }).format(new Date(day.date))
                  : "Unscheduled";
                return (
                  <div
                    key={`${course.id}:${day.id}:${index}`}
                    className="source-assignment-item"
                  >
                    <div className="row between wrap source-assignment-heading">
                      <div>
                        <h3>{day.topic}</h3>
                        <p className="muted small">
                          {date} · {course.title}
                        </p>
                      </div>
                      {amount && (
                        <span className="source-assignment-count">
                          <strong>
                            {amount.count}{" "}
                            {amount.count === 1 ? "page" : "pages"} assigned
                          </strong>
                          <small>{pdfPages?.length} pages in the PDF</small>
                          <meter
                            aria-label="Share of PDF assigned"
                            min={0}
                            max={pdfPages?.length}
                            value={amount.count}
                          />
                        </span>
                      )}
                    </div>
                    <div className="source-assignment-details">
                      {(scope || excluded) && (
                        <dl>
                          {scope && (
                            <>
                              <dt>
                                {printedRanges
                                  ? "Printed pages"
                                  : "Reading scope"}
                              </dt>
                              <dd>
                                {printedRanges ? (
                                  <ul className="printed-page-list">
                                    {printedRanges.map((range, at) => (
                                      <li key={at}>{range}</li>
                                    ))}
                                  </ul>
                                ) : (
                                  scope
                                )}
                              </dd>
                            </>
                          )}
                          {excluded && (
                            <>
                              <dt>Skip</dt>
                              <dd>{excluded}</dd>
                            </>
                          )}
                        </dl>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
          {focusedAssignment && readingPosition && (
            <section
              ref={assignmentCard}
              className="reader-assignment-bar"
              aria-label="Assigned PDF navigation"
            >
              <div className="row between wrap">
                <div>
                  {positionableAssignments.length > 1 && (
                    <select
                      aria-label="Reading assignment"
                      value={focusedAssignment.id}
                      onChange={(event) => {
                        const next = positionableAssignments.find((entry) => entry.id === event.target.value);
                        if (!next || !s || !r) return;
                        const resume = readPdfResume(next.course.id, s.id, r.id, totalPdfPages, next.id);
                        open(s.id, r.id, resume?.page ?? next.item.page ?? next.ranges[0].start,
                          { courseId: next.course.id, assignmentId: next.id });
                      }}
                    >
                      {positionableAssignments.map(({ day, course, id }) => (
                        <option key={id} value={id}>
                          {day.topic} · {day.date || course.title}
                        </option>
                      ))}
                    </select>
                  )}
                  <strong>
                    {readingPosition.remaining} assigned{" "}
                    {readingPosition.remaining === 1 ? "page" : "pages"} left
                    from here
                  </strong>
                  <small>
                    PDF p. {pageNumber} ·{" "}
                    {readingPosition.currentAssigned
                      ? "Assigned"
                      : "Outside assigned ranges"}
                  </small>
                </div>
                {readingPosition.nextSection !== undefined && (
                  <button
                    className="primary"
                    onClick={(event) => {
                      if (readingPosition.nextSection === undefined) return;
                      const button = event.currentTarget;
                      jumpPdfPage(readingPosition.nextSection);
                      // On the last section the button is gone. The keyboard carries on from that section.
                      requestAnimationFrame(() => {
                        if (!button.isConnected)
                          assignmentCard.current?.querySelector<HTMLElement>('[aria-current="location"]')?.focus({ preventScroll: true });
                      });
                    }}
                  >
                    Next assigned section
                  </button>
                )}
              </div>
              {markReading && (
                <div className="row wrap">
                  {markReading}
                  {onReadingSchedule && <button className="quiet" onClick={onReadingSchedule}>Back to reading schedule</button>}
                </div>
              )}
              <div
                className="row wrap"
                role="group"
                aria-label="Assigned PDF ranges"
              >
                {focusedAssignment.ranges.map(({ start, end }, index) => (
                  <button
                    key={index}
                    onClick={() => jumpPdfPage(start)}
                    aria-current={
                      pageNumber >= start && pageNumber <= end
                        ? "location"
                        : undefined
                    }
                  >
                    {start === end
                      ? `PDF p. ${start}`
                      : `PDF pp. ${start}–${end}`}
                  </button>
                ))}
              </div>
            </section>
          )}
          {s.kind === "Image" && r && (
            <MediaImage
              className="captured-original"
              value={r.original}
              alt={s.title}
            />
          )}
          <div
            ref={readingBar}
            className="row wrap reader-bar source-reading-controls"
            role="group"
            aria-label="Reading layout"
            data-slim={slimBar || undefined}
            style={slimBar ? ({ "--bar-height": `${barHeight}px` } as CSSProperties) : undefined}
          >
            {slimBar && readingPosition && (
              <strong className="pages-left">
                {readingPosition.remaining} <span>{readingPosition.remaining === 1 ? "page" : "pages"} </span>left
              </strong>
            )}
            {s.kind !== "Image" && returnToQuiz}
            {pdfPages && (
              <span className="row" role="group" aria-label="PDF view">
                <button
                  aria-pressed={!showOriginal}
                  onClick={() => setPdfView("text")}
                >
                  Reading text
                </button>
                <button
                  aria-pressed={showOriginal}
                  onClick={() => setPdfView("original")}
                >
                  Original page
                </button>
              </span>
            )}
            {pdfPages && (
              <span className="row pdf-page-controls">
                <button
                  aria-label="Previous page"
                  disabled={pdfPageIndex <= 0}
                  onClick={() => jumpPdfPage(pdfPages[pdfPageIndex - 1].number)}
                >
                  ‹
                </button>
                <label>
                  <span className="sr-only">PDF page</span>
                  <select
                    aria-label="PDF page"
                    value={pageNumber}
                    onChange={(e) => jumpPdfPage(Number(e.target.value))}
                  >
                    {pdfPages.map((p) => (
                      <option key={p.number} value={p.number}>
                        Page {p.number}
                        {!p.text ? " · no text found" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  aria-label="Next page"
                  disabled={
                    pdfPageIndex < 0 || pdfPageIndex >= pdfPages.length - 1
                  }
                  onClick={() => jumpPdfPage(pdfPages[pdfPageIndex + 1].number)}
                >
                  ›
                </button>
              </span>
            )}
            {!showOriginal && (
              <>
                <button
                  aria-label="A− Smaller text"
                  disabled={readingSize <= 14}
                  onClick={() => adjustReadingSize(-2)}
                >
                  A−
                </button>
                <button
                  aria-label="A+ Larger text"
                  disabled={readingSize >= 30}
                  onClick={() => adjustReadingSize(2)}
                >
                  A+
                </button>
              </>
            )}
            {hasChinese && (
              <button
                aria-pressed={chineseReading}
                onClick={() => setChineseReading(!chineseReading)}
              >
                {chineseReading
                  ? "Close Chinese reading aid"
                  : "Chinese reading aid"}
              </button>
            )}
            <button
              aria-controls="source-context-notes"
              aria-expanded={showNotes}
              onClick={() => {
                localStorage.setItem(
                  "lumen.source-reader.notes",
                  showNotes ? "hidden" : "shown",
                );
                setShowNotes(!showNotes);
              }}
            >
              {showNotes ? "Hide notes" : `Show notes (${notes.length})`}
            </button>
            <button aria-pressed={focus} onClick={() => setFocus(!focus)}>
              {focus ? "Exit focus" : "Focus view"}
            </button>
            {r && !!r.text.trim() && (onBoards.length ? (
              <details className="reader-more" ref={dismissOnOutside}>
                <summary>Open on a board</summary>
                <div className="reader-boards">
                  {onBoards.map((b) => <button key={b.id} className="quiet" onClick={() => sendToBoard(s.id, r.id, b.id)}><span>{b.title}</span>{b.card && <small>It's on this one</small>}</button>)}
                  <button className="quiet" onClick={() => sendToBoard(s.id, r.id)}><Plus size={14} aria-hidden /> New board</button>
                </div>
              </details>
            ) : <button data-tip="Puts it on a canvas with room for notes, questions and pictures around it" onClick={() => sendToBoard(s.id, r.id)}>Open on a board</button>)}
            {r?.extraction && (
              <details className="reader-more" ref={dismissOnOutside}>
                <summary>More</summary>
                <button
                  onClick={() => download(r.name + ".txt", r.text, "text/plain")}
                >
                  Export extracted text
                </button>
              </details>
            )}
            {slimBar && markReading}
          </div>
          <div
            className="reading-layout"
            data-notes-hidden={!showNotes || undefined}
          >
            <div>
              {citation && <section ref={citationRegion} className="panel" aria-label="Cited passage">
                <h2>Cited passage</h2>
                <p>From the saved quiz question · revision {citation.revision}{citation.page ? ` · PDF page ${citation.page}` : ""}.</p>
                {citationQuote ? <blockquote>{citation.excerpt}</blockquote> : <p>No excerpt was saved with this question. Read the source to check its support.</p>}
                {citationQuote && <p className="muted small">{citationFound
                  ? "This exact passage is present in the saved source text."
                  : "This excerpt could not be located exactly in the saved source text. Check the original; extraction or the saved quote may differ."}</p>}
                {citationPage && pageNumber !== citation.page && <button onClick={() => jumpPdfPage(citation.page!)}>Show cited page {citation.page}</button>}
              </section>}
              {r && r.id !== s.current && (
                <p className="warning">
                  Reading a preserved older revision.{" "}
                  <button onClick={() => open(s.id, s.current, 1)}>
                    Read current revision
                  </button>
                </p>
              )}
              {s.missing && (
                <p className="warning">
                  The external original is marked missing. This saved copy
                  remains available.
                </p>
              )}
              {!showOriginal &&
                r?.extraction?.warnings.map((warning, i) => (
                  <p className="muted small" key={i}>
                    {warning}
                  </p>
                ))}
              {showOriginal && r ? (
                <div ref={originalPages}><PdfOriginal
                  key={r.id}
                  original={r.original}
                  page={pageNumber}
                  onPage={jumpPdfPage}
                  passage={citationFound && citationPage ? { page: citationPage.number, quote: citationQuote } : undefined}
                  hasText={!!pdfPages?.some((p) => p.text.trim())}
                  onReadText={() => setPdfView("text")}
                /></div>
              ) : (
                <article
                  ref={container}
                  className="panel source-reader"
                  style={{ fontSize: readingSize, "--reading-size": `${readingSize}px` } as CSSProperties}
                >
                  {chineseReading && r?.text ? (
                    <ChineseReader
                      key={`${r.id}-${pageNumber}`}
                      text={
                        r.extraction?.pages
                          ? r.extraction.pages.find(
                              (p) => p.number === pageNumber,
                            )?.text || "No text found on this page."
                          : r.text
                      }
                    />
                  ) : r?.extraction ? (
                    <>
                      {r.extraction.pages && <h2>Page {pageNumber}</h2>}
                      <div className="document-text">
                        {sourceText ? (
                          <AnnotatedText
                            text={sourceText}
                            annotations={inlineAnnotations}
                          />
                        ) : (
                          "No text found on this page. Use Original page to see the scan."
                        )}
                      </div>
                    </>
                  ) : (
                    <Rich
                      readingTerms={
                        s.kind === "Markdown" ||
                        /\.(md|markdown)$/i.test(r?.name || "")
                      }
                      annotations={inlineAnnotations}
                      text={
                        r?.text ||
                        "This is a link-only source. Open its location to read the original."
                      }
                    />
                  )}
                </article>
              )}
              {r && <PassageBox area={showOriginal ? originalPages : container} read={readPassage} note={keepWords} actions={passageActions} key={showOriginal ? "page" : "text"} />}
              <div className="row wrap source-actions">
                <button
                  disabled={!sourceText}
                  onClick={() => createQuestions({ id: s.id, revision: r!.id, title: s.title, excerpt: sourceText, ...(pdfPages ? { page: pageNumber } : {}) })}
                >
                  {pdfPages ? "Make questions from this page" : "Make questions"}
                </button>
                <button
                  disabled={!sourceText}
                  onClick={() => openSourceAssistance()}
                >
                  Explore with AI
                </button>
                {!!sourceText && (
                  <button onClick={() => openSourceAssistance("annotate")}>
                    Draft annotations
                  </button>
                )}
              </div>
              {hasChinese && chineseReading && (
                <p className="muted small">
                  Hover, tap or focus a word for automatic pinyin and
                  dictionary senses. Meanings may not fit the context. This
                  view shows plain source text. Dictionary:{" "}
                  <a
                    href="https://www.mdbg.net/chinese/dictionary?page=cc-cedict"
                    target="_blank"
                    rel="noreferrer"
                  >
                    CC-CEDICT / MDBG
                  </a>
                  , CC BY-SA 4.0.
                </p>
              )}
              <details className="panel source-meta" key={s.id}>
                <summary>Source details and revisions</summary>
                <span className="badge">{s.kind} · original preserved</span>
                <label>
                  Title
                  <input
                    value={s.title}
                    onChange={(e) =>
                      act(editSource(s.id, () => ({ title: e.target.value })))
                    }
                  />
                </label>
                <label>
                  Location / source link
                  <input
                    value={s.location}
                    onChange={(e) =>
                      act(editSource(s.id, () => ({ location: e.target.value })))
                    }
                  />
                </label>
                <label>
                  Author
                  <input
                    value={s.author}
                    onChange={(e) =>
                      act(editSource(s.id, () => ({ author: e.target.value })))
                    }
                  />
                </label>
                <label>
                  Revision
                  <select
                    value={r?.id}
                    onChange={(e) => {
                      open(s.id, e.target.value, 1);
                    }}
                  >
                    {s.revisions.map((x, i) => (
                      <option key={x.id} value={x.id}>
                        Revision {i + 1} · {date(x.created)}
                        {x.id === s.current ? " · current" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="row wrap">
                  <button
                    onClick={() => {
                      if (r && isRef(r.original))
                        getBlob(refHash(r.original)).then((b) => {
                          if (!b) {
                            notify("This original's stored file is missing.");
                            return;
                          }
                          const u = URL.createObjectURL(b.blob);
                          const a = document.createElement("a");
                          a.href = u;
                          a.download = r.name;
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(u), 1000);
                        });
                      else if (r?.original.startsWith("data:")) {
                        const a = document.createElement("a");
                        a.href = r.original;
                        a.download = r.name;
                        a.click();
                      } else
                        download(
                          r?.name || s.title,
                          r?.original || "",
                          "text/plain",
                        );
                    }}
                  >
                    Download original
                  </button>
                  {/^https?:\/\//.test(s.location) && (
                    <a
                      className="button"
                      href={s.location}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open external source
                    </a>
                  )}
                  <label className="file small">
                    Add file revision
                    <input
                      type="file"
                      accept={sourceFileAccept}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) ingest(f, s);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <button
                    onClick={() =>
                      act(editSource(s.id, (now) => ({ missing: !now.missing })))
                    }
                  >
                    {s.missing
                      ? "Mark available"
                      : "Mark external original missing"}
                  </button>
                </div>
                {s.missing && (
                  <p className="warning">
                    The external original is marked missing. Saved copies,
                    revisions and notes remain available.
                  </p>
                )}
                <p className="muted small">
                  Files are copied only when you choose them. External folders
                  are never modified. Browser copies cannot automatically detect
                  later filesystem changes.
                </p>
              </details>
            </div>
            {showNotes && (
              <PanelResize
                panel={notesWidth}
                label="Resize notes panel"
                controls="source-context-notes"
                side="right"
                className="notes-resize"
              />
            )}
            <aside
              id="source-context-notes"
              hidden={!showNotes}
              aria-label="Source notes"
            >
              <div className="row between wrap source-notes-heading">
                <h2>Notes in context</h2>
                <button className="quiet" onClick={() => newNote()}>
                  {pdfPages ? "Add page note" : "Add note"}
                </button>
              </div>
              {hiddenHere.length > 0 && s && (
                <p className="source-hidden"><span>{hiddenHere.length} hidden {hiddenHere.length === 1 ? "phrase" : "phrases"}</span><button className="quiet" onClick={() => goOver(hiddenIn(s.id))}>Go over</button></p>
              )}
              {pdfPages && <h3>PDF page {pageNumber}</h3>}
              {pageNotes.map(sourceNoteCard)}
              {!pageNotes.length && (
                <p className="muted small">
                  {pdfPages
                    ? "No notes on this page. Select some words to write one."
                    : "No notes yet. Select some words to write one."}
                </p>
              )}
              {documentNotes.length > 0 && (
                <details className="source-other-notes">
                  <summary>Whole document ({documentNotes.length})</summary>
                  {documentNotes.map(sourceNoteCard)}
                </details>
              )}
              {otherNotes.length > 0 && (
                <details className="source-other-notes">
                  <summary>
                    Other pages or revisions ({otherNotes.length})
                  </summary>
                  {otherNotes.map(sourceNoteCard)}
                </details>
              )}
            </aside>
          </div>
        </>
      ) : (
        <>
          <div className="row wrap" role="group" aria-label="Library sections">
            <button
              className="quiet"
              aria-pressed={librarySection === "notes"}
              onClick={() => setLibrarySection("notes")}
            >
              Notes · {libraryNotes.length}
            </button>
            <button
              className="quiet"
              aria-pressed={librarySection === "sources"}
              onClick={() => setLibrarySection("sources")}
            >
              Sources · {librarySources.length}
            </button>
          </div>
          {librarySection === "sources" && (
            <>
              <label className="source-library-search">
                Find a source
                <input
                  type="search"
                  value={sourceQuery}
                  onChange={(event) => setSourceQuery(event.target.value)}
                  placeholder="Title, author or file"
                />
              </label>
              <div className="source-grid">
                {shownSources.map((s) => (
                  <button
                    className="panel source-card"
                    key={s.id}
                    data-tip={peeks(w).source(s)}
                    onClick={() => {
                      sr("");
                      open(s.id);
                    }}
                  >
                    <FileText size={22} />
                    <span className="badge">{s.kind}</span>
                    <h2>{s.title}</h2>
                    <p className="muted truncate">{s.location}</p>
                    <span>
                      {s.revisions.length} preserved revision
                      {s.revisions.length !== 1 ? "s" : ""}
                      {s.missing ? " · external original missing" : ""}
                    </span>
                  </button>
                ))}
              </div>
              {!shownSources.length && (
                <Empty
                  title={
                    sourceTerm
                      ? "No sources match"
                      : activeCourse
                        ? "No sources for this course"
                        : "Bring something you want to understand"
                  }
                >
                  <p>
                    Bring PDF, Word, Markdown or plain text. Your originals and
                    your notes remain separate.
                  </p>
                </Empty>
              )}
            </>
          )}
          {librarySection === "notes" && (
            <>
              <div className="row between wrap">
                <div>
                  <h2>Your notes</h2>
                  <p className="muted small">
                    {shownNotes.length} of {libraryNotes.length} notes
                    {!activeCourse && " · Inbox holds notes without a course."}
                  </p>
                </div>
              </div>
              <div className="panel row wrap note-library-tools">
                <label>
                  Find a note
                  <input
                    type="search"
                    value={noteQuery}
                    onChange={(e) => setNoteQuery(e.target.value)}
                    placeholder="Title, text or source"
                  />
                </label>
                {!activeCourse && (
                  <label>
                    Course
                    <select
                      value={courseFilter}
                      onChange={(e) => {
                        setCourseFilter(e.target.value);
                        setTagFilter("");
                      }}
                    >
                      <option value="">All courses</option>
                      <option value="inbox">Inbox · no course</option>
                      {w.courses.map((c) => (
                        <option value={c.id} key={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Sort notes
                  <select
                    value={noteSort}
                    onChange={(e) =>
                      setNoteSort(e.target.value as NoteFilter["sort"])
                    }
                  >
                    <option value="updated">Recently edited</option>
                    <option value="created">Recently created</option>
                    <option value="title">Title A to Z</option>
                  </select>
                </label>
              </div>
              {allTags.length > 0 && (
                <div
                  className="row wrap small"
                  aria-label="Filter notes by tag"
                >
                  <button
                    className={tagFilter ? "" : "primary"}
                    onClick={() => setTagFilter("")}
                  >
                    All
                  </button>
                  {allTags.map((t) => (
                    <button
                      key={t}
                      className={tagFilter === t ? "primary" : ""}
                      aria-pressed={tagFilter === t}
                      onClick={() => setTagFilter(tagFilter === t ? "" : t)}
                    >
                      #{t}
                    </button>
                  ))}
                </div>
              )}
              <NoteLibrary
                notes={shownNotes}
                courses={w.courses}
                grouped={!activeCourse}
                enabled
                actions={{
                  open: (n) => sn(n),
                  addToCourse: addNotesToCourse,
                  removeFromCourse: (chosen, c) => {
                    const ids = chosen.map((n) => n.id);
                    organize((current) => current.map((x) => (ids.includes(x.id) ? unlinkNoteFromCourse(x, c) : x)));
                    notify(`Removed ${noteNames(chosen)} from ${c.title}.`);
                  },
                  remove: (chosen) => void removeNotes(chosen),
                  drop: (chosen, target) => {
                    if (target === "trash") return void removeNotes(chosen);
                    const c = w.courses.find((x) => "course:" + x.id === target);
                    if (c) addNotesToCourse(chosen, c);
                  },
                }}
              />
              {!shownNotes.length && (
                <Empty
                  title={
                    libraryNotes.length ? "No notes match" : "Start with a note"
                  }
                >
                  <p>
                    {libraryNotes.length
                      ? activeCourse
                        ? "Try another topic or phrase."
                        : "Try another course, topic or phrase."
                      : "Write first, then link a course or source when useful."}
                  </p>
                  <button onClick={() => newNote()}>
                    New note
                    {w.courses.find((c) => c.id === courseFilter)
                      ? " for this course"
                      : ""}
                  </button>
                </Empty>
              )}
            </>
          )}
        </>
      )}
      {adding && (
        <Modal
          title="Add a source"
          close={() => {
            cancelImport();
            sa(false);
          }}
        >
          <p>
            Read a selected file or inventory a folder. Nothing is copied from a
            folder until you select a file below.
          </p>
          <label className="file">
            Choose PDF, Word or a text / Markdown file
            <input
              type="file"
              accept={sourceFileAccept}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) ingest(f);
                e.target.value = "";
              }}
            />
          </label>
          <label className="file">
            Inventory a selected folder
            <input
              type="file"
              {...({ webkitdirectory: "" } as any)}
              multiple
              onChange={async (e) => {
                const files = Array.from(e.target.files || []).filter((f) =>
                  supportedSourceFile(f.name),
                );
                si(files);
                setFolderCompare(null);
                try {
                  setFolderCompare(
                    await compareFolder(
                      await Promise.all(
                        files.map(async (f) => ({
                          path: f.webkitRelativePath || f.name,
                          bytes: await f.arrayBuffer(),
                        })),
                      ),
                      w.sources,
                    ),
                  );
                } catch {
                  setFolderCompare(null);
                }
              }}
            />
          </label>
          {inventory.length > 0 && (
            <div className="preview-list">
              <p>
                {inventory.length} supported files found. Select one to copy
                into Lumen.
              </p>
              {inventory.map((f, i) => {
                const path = f.webkitRelativePath || f.name;
                const entry = folderCompare?.entries.find(
                  (x) => x.path === path,
                );
                const existing = entry?.sourceId
                  ? w.sources.find((x) => x.id === entry.sourceId)
                  : undefined;
                return (
                  <button
                    key={i}
                    disabled={entry?.status === "unchanged"}
                    onClick={() => {
                      sl(f.webkitRelativePath);
                      ingest(
                        f,
                        entry?.status === "changed" ? existing : undefined,
                      );
                    }}
                  >
                    {path}
                    {entry && ` (${entry.status})`}
                  </button>
                );
              })}
              {folderCompare && folderCompare.absent.length > 0 && (
                <p>
                  Not in this folder (kept in Lumen):{" "}
                  {folderCompare.absent.map((a) => a.path).join(", ")}
                </p>
              )}
            </div>
          )}
          <hr />
          <label>
            Title
            <input
              autoFocus
              value={title}
              onChange={(e) => st(e.target.value)}
            />
          </label>
          <label>
            Location / link (optional)
            <input
              value={location}
              onChange={(e) => sl(e.target.value)}
              placeholder="Book chapter, note path, or URL"
            />
          </label>
          <label>
            Original text
            <textarea
              className="import-text"
              value={text}
              onChange={(e) => sx(e.target.value)}
              placeholder="# A passage worth keeping"
            />
          </label>
          <div className="row">
            <button
              className="primary"
              disabled={!title.trim() || !text.trim()}
              onClick={() => addText(text, title + ".md")}
            >
              Preserve text source
            </button>
            <button
              disabled={!title.trim() || !location.trim()}
              onClick={() => addText("", title)}
            >
              Save link only
            </button>
          </div>
          <p className="muted">
            PDF and Word (.docx) are read on this device, up to 20 MB. Preview
            extracted text before importing. Scanned documents need OCR
            elsewhere. Legacy .doc and slides need a PDF or text export.
          </p>
        </Modal>
      )}
      {pending && (
        <Modal title="Review document import" close={cancelImport}>
          <h2>{pending.file.title || pending.file.name}</h2>
          <p>
            {pending.file.extraction?.pages
              ? `${pending.file.extraction.pages.length} PDF pages`
              : "Word document"}{" "}
            · {pending.file.text.length.toLocaleString()} extracted characters.
            Nothing has been added yet.
          </p>
          {pending.file.extraction?.warnings.map((warning, i) => (
            <p className="warning small" key={i}>
              {warning}
            </p>
          ))}
          <pre className="document-text import-document-preview">
            {pending.file.text.slice(0, 12000)}
          </pre>
          {pending.file.text.length > 12000 && (
            <p className="muted small">
              Preview shows the first 12,000 characters. All extracted text is
              included when you import.
            </p>
          )}
          <div className="row wrap">
            <button
              className="primary"
              onClick={() => {
                const { file, existing, path } = pending;
                addText(
                  file.text,
                  file.name,
                  file.original,
                  file.modified,
                  existing,
                  path,
                  file.extraction,
                  file.title,
                  file.author,
                );
                setPending(null);
              }}
            >
              {pending.existing
                ? "Preserve document revision"
                : "Preserve document source"}
            </button>
            <button
              onClick={() =>
                download(
                  pending.file.name + ".txt",
                  pending.file.text,
                  "text/plain",
                )
              }
            >
              Download extracted text for review
            </button>
            <button onClick={cancelImport}>Cancel import</button>
          </div>
        </Modal>
      )}
      {note && (
        <Modal
          title={
            w.notes.some((n) => n.id === note.id) ? "Edit note" : "Save a note"
          }
          close={closeNote}
        >
          <span className="badge">
            {note.authorship}
            {note.reviewed ? " · reviewed" : " · unreviewed"}
          </span>
          <label>
            Note title
            <input
              autoFocus
              value={note.title}
              onChange={(e) => keepNote({ ...note, title: e.target.value })}
            />
          </label>
          <label>
            Add to a course
            <select
              value=""
              onChange={(e) => {
                const course = w.courses.find((c) => c.id === e.target.value);
                if (course && !belongsToCourse(note, course))
                  keepNote(linkNoteToCourse(note, course));
              }}
            >
              <option value="">Choose a course</option>
              {w.courses.map((c) => (
                <option
                  key={c.id}
                  value={c.id}
                  disabled={belongsToCourse(note, c)}
                >
                  {c.title}
                  {belongsToCourse(note, c) ? " · already linked" : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="row wrap small" aria-label="Linked courses">
            {w.courses
              .filter((c) => belongsToCourse(note, c))
              .map((c) => {
                const inherited =
                  !!note.sourceId &&
                  c.objectives.some((o) => o.sourceId === note.sourceId);
                return (
                  <span className="badge" key={c.id}>
                    {c.title}
                    {inherited ? (
                      " · from source"
                    ) : (
                      <button
                        className="quiet"
                        aria-label={`Remove course link: ${c.title}`}
                        onClick={() => keepNote(unlinkNoteFromCourse(note, c))}
                      >
                        Remove
                      </button>
                    )}
                  </span>
                );
              })}
          </div>
          <InteractiveExample note={note} change={keepNote} />
          {note.excerpt && <blockquote>{note.excerpt}</blockquote>}
          <div className="row wrap" role="tablist" aria-label="Note view">
            <button
              role="tab"
              aria-selected={!notePreview}
              className={notePreview ? "" : "primary"}
              onClick={() => setNotePreview(false)}
            >
              Write
            </button>
            <button
              role="tab"
              aria-selected={notePreview}
              className={notePreview ? "primary" : ""}
              onClick={() => setNotePreview(true)}
            >
              Preview
            </button>
            <button
              onClick={() => {
                const gap = note.body && !note.body.endsWith("\n") ? "\n" : "";
                keepNote({ ...note, body: note.body + gap + "$$\n\n$$\n" });
                setNotePreview(false);
              }}
            >
              Math block
            </button>
          </div>
          {notePreview ? (
            <div className="note-preview">
              <button
                aria-pressed={noteChinese}
                onClick={() => setNoteChinese(!noteChinese)}
              >
                {noteChinese
                  ? "Hide Chinese reading aid"
                  : "Chinese reading aid"}
              </button>
              {noteChinese && (
                <p className="muted small">
                  Hover, tap or focus for help. Explicit annotations supply
                  readings and meanings; other text uses automatic pinyin and
                  dictionary senses, which may not fit the context. Dictionary:{" "}
                  <a
                    href="https://www.mdbg.net/chinese/dictionary?page=cc-cedict"
                    target="_blank"
                    rel="noreferrer"
                  >
                    CC-CEDICT / MDBG
                  </a>
                  , CC BY-SA 4.0.
                </p>
              )}
              <Rich
                chineseReading={noteChinese}
                text={
                  resolveWikilinks(note.body, w.notes) ||
                  "*Nothing written yet.*"
                }
              />
            </div>
          ) : (
            <label>
              Your note
              <textarea
                className="note-editor"
                value={note.body}
                placeholder="Link notes with [[Note title]]. Tag with #topic or #topic/sub. Math: $x^2$ or $$ blocks."
                onChange={(e) => keepNote({ ...note, body: e.target.value })}
              />
            </label>
          )}
          {!notePreview && (
            <details className="muted small">
              <summary>Formatting, tags and Mandarin help</summary>
              Organize with #topic or #topic/subtopic. For Mandarin help, write{" "}
              <code>{"{{汉字|hàn zì|Chinese characters}}"}</code>. Preview with
              the Chinese reading aid to show your reading and meaning;
              unannotated text has automatic pinyin and available dictionary
              senses.
            </details>
          )}
          {tagsOf(note.body).length > 0 && (
            <p className="row wrap small" aria-label="Tags">
              {tagsOf(note.body).map((t) => (
                <span className="badge" key={t}>
                  #{t}
                </span>
              ))}
            </p>
          )}
          {backlinks(note, w.notes).length > 0 && (
            <p className="small">
              Linked from:{" "}
              {backlinks(note, w.notes).map((n, i) => (
                <span key={n.id}>
                  {i > 0 && ", "}
                  <a href={"#note=" + encodeURIComponent(n.id)}>{n.title}</a>
                </span>
              ))}
            </p>
          )}
          {!!note.history?.length && (
            <details className="small">
              <summary>Earlier versions ({note.history.length})</summary>
              <ul>
                {[...note.history].reverse().map((h) => (
                  <li key={h.at}>
                    {new Date(h.at).toLocaleString()} ·{" "}
                    {h.body.length.toLocaleString()} characters{" "}
                    <button
                      onClick={() =>
                        keepNote(
                          { ...note, title: h.title, body: h.body },
                          true,
                        )
                      }
                    >
                      Restore (keeps the current text in history)
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={note.reviewed}
              onChange={(e) =>
                keepNote({ ...note, reviewed: e.target.checked })
              }
            />
            I have reviewed this material
          </label>
          {note.sourceId && (
            <p className="muted">
              Source:{" "}
              {w.sources.find((s) => s.id === note.sourceId)?.title ||
                "Missing source"}{" "}
              · revision {note.sourceRevision?.slice(0, 8)}
              {note.sourcePage ? ` · page ${note.sourcePage}` : ""}
            </p>
          )}
          <div className="row wrap">
            <button
              className="primary"
              onClick={() => {
                if (act(saveNote({ ...note, updated: Date.now() }, noteSeen.current)) !== undefined) closeNote();
              }}
            >
              Done
            </button>
            <button
              onClick={() => {
                createCards(note);
                closeNote();
              }}
            >
              Create a card from this note
            </button>
            <button
              disabled={!w.notes.some((n) => n.id === note.id)}
              data-tip="Review an organization proposal in Learning studio"
              onClick={() => {
                assist([
                  {
                    kind: "note",
                    id: note.id,
                    title: note.title,
                    text: note.body.slice(0, 6000),
                    sourceId: note.sourceId,
                    revision: note.sourceRevision,
                  },
                ], undefined, closeNote);
              }}
            >
              Organize with assistance
            </button>
            <button
              onClick={() =>
                download(
                  note.title + ".md",
                  (note.sourceId
                    ? `Source: ${w.sources.find((s) => s.id === note.sourceId)?.title || "Missing source"}${note.sourcePage ? ` · page ${note.sourcePage}` : ""} · revision ${note.sourceRevision || "unspecified"}\n\n`
                    : "") +
                    (note.excerpt ? "> " + note.excerpt + "\n\n" : "") +
                    note.body,
                  "text/markdown",
                )
              }
            >
              Export Markdown
            </button>
            {note.sourceId && (
              <button
                onClick={() => {
                  open(note.sourceId, note.sourceRevision, note.sourcePage);
                  setPageNumber(note.sourcePage || 1);
                  sr(note.sourceRevision || "");
                  closeNote();
                }}
              >
                Return to exact source revision
              </button>
            )}
            {w.notes.some((n) => n.id === note.id) && (
              <button
                className="danger"
                onClick={async () => {
                  if (
                    await askConfirm(`Delete this note? It stays in Recently deleted for ${TRASH_DAYS} days.`, {
                      title: "Delete note",
                      confirmLabel: "Delete note",
                      danger: true,
                    })
                  ) {
                    if (act((current) => trashNotes(current, [note.id]), { undo: "separate" }) !== undefined) closeNote();
                  }
                }}
              >
                Delete
              </button>
            )}
          </div>
          <p className="muted small">
            Note edits autosave on this device. Watch the save bar before
            closing the app. Done closes this editor; it does not change review
            status.
          </p>
        </Modal>
      )}
    </>
  );
}
