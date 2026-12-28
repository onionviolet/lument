import type { FileCourse } from "./rehearsal/course-file";
import type { Board } from "./board/model";
import type { ReadingImport } from "./reading-intake";
import type { ExamProfile } from "./exam-profile";
import type { SavedStudyFile, StudyFileProposal } from "./study-files";
import type { ReadingDay } from "./reading-schedule";
import type {
  QuestionCollection,
  QuestionDraft,
  AssessmentRun,
  ChoiceAttempt,
  ChoiceMark,
} from "./assessment";
import type { CoursePolicy, GuideAttempt, GuideProgress, StudyGuide } from "./guide";
export const id = () => crypto.randomUUID();
export type Mode =
  "Flashcards" | "Learn" | "Test" | "Write" | "Spell" | "Match";
export type QuestionKind =
  "flash" | "typed" | "choice" | "boolean" | "matching";
export interface Card {
  artifactId?: string;
  authorship?: "learner" | "AI draft" | "original demo";
  noteId?: string;
  sourceRevision?: string;
  sourcePage?: number;
  id: string;
  revision: number;
  term: string;
  definition: string;
  // What the lesson reader last wrote as the definition. While they match, a corrected
  // lesson may replace it; a hand edit makes them differ.
  readerDefinition?: string;
  termImage?: string;
  definitionImage?: string;
  // A diagram label: the marker's place on definitionImage, as fractions of its
  // width and height. The term is the label the learner names.
  hotspot?: { x: number; y: number };
  alternatives: string[];
  explanation: string;
  notes: string;
  tags: string;
  starred: boolean;
  sourceId?: string;
}
export interface SetData {
  id: string;
  title: string;
  description: string;
  cards: Card[];
  folderId?: string;
  favorite: boolean;
  archived: boolean;
  updated: number;
  demo?: boolean;
  // Position in your own order (Sort: Your order). Unset sets follow, newest first.
  order?: number;
}
export interface Folder {
  archived?: boolean;
  id: string;
  title: string;
  parentId?: string;
}
export interface Review {
  cardId: string;
  revision: number;
  correct: number;
  wrong: number;
  known: number;
  streak: number;
  due: number;
  last: number;
  interval: number;
  /** What the card had earned just before its latest miss, and which answer that was, in case the miss was a mistake. */
  beforeMiss?: { id: string } & Pick<Review, "known" | "correct" | "wrong" | "streak" | "interval" | "due" | "last">;
}
export interface Attempt {
  id: string;
  cardId: string;
  revision: number;
  prompt: string;
  expected: string;
  response: string;
  correct: boolean | null;
  override?: boolean;
  kind: string;
  time: number;
  latency: number;
  sourceId?: string;
}
export interface Options {
  direction: "term" | "definition";
  filter: "all" | "starred" | "missed" | "unmastered" | "due";
  shuffle: boolean;
  strict: boolean;
  punctuation: boolean;
  count: number;
  types: QuestionKind[];
  timer: number;
  speed: number;
  lang: string;
  voice: string;
}
export interface Question {
  accepted?: string[];
  id: string;
  card: Card;
  kind: QuestionKind;
  choices: string[];
  expected: string;
  prompt: string;
  statement?: string;
  truth?: boolean;
}
export interface Session {
  id: string;
  setIds: string[];
  reviewFrom?: "home" | "stats";
  title: string;
  mode: Mode;
  questions: Question[];
  index: number;
  flipped: boolean;
  responses: Record<string, string>;
  attempts: Attempt[];
  done: boolean;
  started: number;
  ended?: number;
  options: Options;
  matchSelected?: string;
  matched: string[];
  matchOrder: string[];
  feedback?: string;
  retryIds: string[];
  hint: number;
}
export interface SourceRevision {
  id: string;
  text: string;
  original: string;
  name: string;
  modified: number;
  created: number;
  extraction?: DocumentExtraction;
}
export interface DocumentExtraction {
  adapter: "pdfjs" | "mammoth";
  version: string;
  warnings: string[];
  pages?: { number: number; text: string }[];
}
export interface Source {
  id: string;
  title: string;
  location: string;
  author: string;
  kind: string;
  revisions: SourceRevision[];
  current: string;
  missing: boolean;
  demo?: boolean;
}
export interface Note {
  artifactId?: string;
  id: string;
  title: string;
  body: string;
  sourceId?: string;
  sourceRevision?: string;
  sourcePage?: number;
  excerpt?: string;
  /** A little of the text on each side, to tell equal phrases apart. */
  before?: string;
  after?: string;
  created: number;
  updated: number;
  authorship: "learner" | "AI draft";
  reviewed: boolean;
  history?: { at: number; title: string; body: string }[];
}
export interface Activity {
  artifactId?: string;
  sourceRevision?: string;
  id: string;
  title: string;
  kind: "number" | "code" | "argument";
  prompt: string;
  answer: string;
  tolerance?: number;
  explanation: string;
  hint: string;
  rubric?: string;
  sourceId: string;
}
export interface Objective {
  id: string;
  title: string;
  sourceId: string;
  setId: string;
  activity: Activity;
  introduced: boolean;
  studied: boolean;
}
export interface Course {
  id: string;
  title: string;
  subject: string;
  description: string;
  objectives: Objective[];
  readingSchedule?: ReadingDay[];
  studySetIds?: string[];
  // Question collections the learner filed here by hand, on top of those matched by source or objective.
  questionCollectionIds?: string[];
  demo?: boolean;
}
export interface Evidence {
  reviewDue?: number;
  reviewInterval?: number;
  reviewStreak?: number;
  prompt?: string;
  expected?: string;
  sourceRevision?: string;
  id: string;
  courseId: string;
  objectiveId: string;
  response: string;
  time: number;
  correct: boolean | null;
  settled?: boolean;
  feedback: string;
}
export const palettes = ["indigo", "forest", "parchment"] as const;
// What a workspace with no saved choice shows.
export const defaultPalette = "parchment" as const;
export type Palette = (typeof palettes)[number];

// A deleted set or note, kept for TRASH_DAYS so it can be restored.
export type TrashEntry = { id: string; deletedAt: number } & (
  | { kind: "set"; item: SetData }
  | { kind: "note"; item: Note }
);
export interface Workspace {
  // Study boards (src/board). Backup envelope 13 when there are any.
  boards?: Board[];
  fileCourses?: FileCourse[];
  studyFiles?: SavedStudyFile[];
  studyFileProposals?: StudyFileProposal[];
  trash?: TrashEntry[];
  readingImports?: ReadingImport[];
  questionCollections?: QuestionCollection[];
  questionDrafts?: QuestionDraft[];
  assessmentRuns?: AssessmentRun[];
  questionAttempts?: ChoiceAttempt[];
  questionMarks?: ChoiceMark[];
  // Interactive study guides (docs/STUDY-GUIDES-AND-EXAM-REHEARSAL.md).
  guides?: StudyGuide[];
  guideAttempts?: GuideAttempt[];
  guideProgress?: GuideProgress[];
  coursePolicies?: CoursePolicy[];
  // Exam profiles (XR1). Backup envelope 10.
  examProfiles?: ExamProfile[];
  ai?: AIConfiguration;
  artifacts?: AIArtifact[];
  schema: 1;
  sets: SetData[];
  folders: Folder[];
  reviews: Review[];
  sessions: Session[];
  sources: Source[];
  notes: Note[];
  courses: Course[];
  evidence: Evidence[];
  preferences: {
    goal: number;
    theme: "light" | "dark";
    palette?: Palette;
    aiEnabled: boolean;
    aiEndpoint: string;
    aiModel: string;
  };
}
export const blank = (): Workspace => ({
  schema: 1,
  sets: [],
  folders: [],
  reviews: [],
  sessions: [],
  sources: [],
  notes: [],
  courses: [],
  evidence: [],
  preferences: {
    goal: 10,
    theme: "light",
    aiEnabled: false,
    aiEndpoint: "http://localhost:11434/api/chat",
    aiModel: "llama3.2",
  },
});
export const newCard = (): Card => ({
  id: id(),
  revision: 1,
  term: "",
  definition: "",
  alternatives: [],
  explanation: "",
  notes: "",
  tags: "",
  starred: false,
  authorship: "learner",
});
export const newSet = (title = "Untitled set"): SetData => ({
  id: id(),
  title,
  description: "",
  cards: [newCard()],
  favorite: false,
  archived: false,
  updated: Date.now(),
});
export const defaults: Options = {
  direction: "term",
  filter: "all",
  shuffle: false,
  strict: false,
  punctuation: true,
  count: 12,
  types: ["choice", "typed", "boolean", "matching"],
  timer: 0,
  speed: 1,
  lang: "en-US",
  voice: "",
};

export type Page =
  | "home"
  | "file-study"
  | "board"
  | "decks"
  | "sets"
  | "set"
  | "editor"
  | "setup"
  | "study"
  | "sources"
  | "reader"
  | "courses"
  | "settings"
  | "stats"
  | "ai"
  | "questions"
  | "quiz"
  | "guides"
  | "trash";

export const capabilities = [
  "text",
  "structured",
  "long-context",
  "embedding",
  "reranking",
  "vision",
  "document",
  "image",
  "speech-recognition",
  "speech-synthesis",
  "code-reasoning",
  "tool-use",
  "math-reasoning",
  "low-latency",
  "offline",
] as const;
export type Capability = (typeof capabilities)[number];
export type AIPolicy =
  | "local-only"
  | "prefer-local"
  | "balanced"
  | "best-available"
  | "ask-external";
export type AIAction =
  | "explain"
  | "annotate"
  | "hint"
  | "question"
  | "feedback"
  | "practice"
  | "assessment"
  | "course"
  | "critique"
  | "improve"
  | "organize-notes"
  | "study-sheet";
export type TutoringStyle =
  "guided" | "socratic" | "concise" | "worked" | "challenge" | "exam";
export type ArtifactStatus =
  | "generated"
  | "reviewed"
  | "accepted"
  | "learner-edited"
  | "superseded"
  | "rejected";
export interface AIProvider {
  reasoning?: boolean;
  timeoutSeconds?: number;
  id: string;
  name: string;
  endpoint: string;
  adapter: "ollama" | "openai" | "gateway";
  locality: "device" | "network" | "external";
  model: string;
  capabilities: Capability[];
  enabled: boolean;
  permitted: boolean;
  contextChars: number;
  cost: number;
  quality: number;
  latency: number;
}
export interface AIConfiguration {
  policy: AIPolicy;
  style: TutoringStyle;
  providers: AIProvider[];
  routes: Partial<Record<AIAction, string>>;
  memory: { id: string; text: string }[];
  dismissedRecommendations?: string[];
}
export interface ContextItem {
  sourcePage?: number;
  kind:
    | "source"
    | "note"
    | "card"
    | "objective"
    | "attempt"
    | "preference"
    | "course";
  id: string;
  title: string;
  text: string;
  revision?: string;
  sourceId?: string;
}
export interface AIArtifact {
  outboundRequest?: string;
  id: string;
  title: string;
  body: string;
  action: AIAction;
  status: ArtifactStatus;
  created: number;
  updated: number;
  provider: {
    id: string;
    name: string;
    model: string;
    adapter: AIProvider["adapter"];
    locality: AIProvider["locality"];
  };
  context: ContextItem[];
  request: string;
  original: string;
  versions: { body: string; time: number }[];
  targetIds: string[];
}
