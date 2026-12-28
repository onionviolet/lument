import { lazy, useState, type ComponentProps, type ComponentType } from "react";
import type { Page as RoutePage } from "./model";

// Page components are split out of the opening bundle. App wraps the page area
// in one Suspense boundary. Only an actual route or navigation intent loads it.
// After a page's chunk has loaded it renders directly, without suspending, so
// navigation does not wait on React's suspense reveal.
const loaders = new Map<string, () => Promise<unknown>>();
function page<C extends ComponentType<any>>(route: string, load: () => Promise<C>) {
  let loaded: C | undefined;
  let pending: Promise<C> | undefined;
  const ready = () => pending ??= load()
    .then((c) => (loaded = c))
    .catch((error) => {
      pending = undefined;
      throw error;
    });
  loaders.set(route, ready);
  const Lazy = lazy(() => ready().then((c) => ({ default: c })));
  return function Page(props: ComponentProps<C>) {
    // Fixed per mount: switching type later would remount the page and drop its state.
    const [Component] = useState(() => (loaded ?? Lazy) as ComponentType<ComponentProps<C>>);
    return <Component {...props} />;
  };
}
export function preloadPage(route: RoutePage, courseId?: string): Promise<unknown> {
  return loaders.get(route === "courses" && courseId ? "course-home" : route)?.() ?? Promise.resolve();
}
export const StudyDecks = page("decks", () => import("./StudyDecks").then((m) => m.default));
export const SetPage = page("set", () => import("./SetPage").then((m) => m.default));
export const Editor = page("editor", () => import("./Editor").then((m) => m.default));
export const Study = page("study", () => import("./Study").then((m) => m.default));
export const FolderReader = page("reader", () => import("./FolderReader").then((m) => m.FolderReader));
export const Sources = page("sources", () => import("./Library").then((m) => m.Sources));
export const CourseHome = page("course-home", () => import("./CourseHome").then((m) => m.CourseHome));
export const Courses = page("courses", () => import("./Courses").then((m) => m.Courses));
export const QuizHub = page("quiz", () => import("./QuizHub").then((m) => m.default));
export const Assessments = page("questions", () => import("./Assessments").then((m) => m.default));
export const AIWorkspace = page("ai", () => import("./AIWorkspace").then((m) => m.default));
export const ActivityPage = page("stats", () => import("./ActivityPage").then((m) => m.default));
export const SettingsPage = page("settings", () => import("./SettingsPage").then((m) => m.default));

export const FileStudyPage = page("file-study", () => import("./rehearsal/FileStudyPage").then((m) => m.default));
export const BoardPage = page("board", () => import("./board/Board").then((m) => m.default));
