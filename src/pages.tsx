import { lazy, useState, type ComponentProps, type ComponentType } from "react";

// Page components are split out of the opening bundle. App wraps the page area
// in one Suspense boundary and calls preloadPages once the workspace is open.
// After a page's chunk has loaded it renders directly, without suspending, so
// navigation does not wait on React's suspense reveal.
const loaders: (() => Promise<unknown>)[] = [];
function page<C extends ComponentType<any>>(load: () => Promise<C>) {
  let loaded: C | undefined;
  const ready = () => load().then((c) => (loaded = c));
  loaders.push(ready);
  const Lazy = lazy(() => ready().then((c) => ({ default: c })));
  return function Page(props: ComponentProps<C>) {
    // Fixed per mount: switching type later would remount the page and drop its state.
    const [Component] = useState(() => (loaded ?? Lazy) as ComponentType<ComponentProps<C>>);
    return <Component {...props} />;
  };
}
let preloaded = false;
export function preloadPages() {
  if (preloaded) return;
  preloaded = true;
  for (const load of loaders) void load().catch(() => {});
}
export const StudyDecks = page(() => import("./StudyDecks").then((m) => m.default));
export const SetPage = page(() => import("./SetPage").then((m) => m.default));
export const Editor = page(() => import("./Editor").then((m) => m.default));
export const Study = page(() => import("./Study").then((m) => m.default));
export const FolderReader = page(() => import("./FolderReader").then((m) => m.FolderReader));
export const Sources = page(() => import("./Library").then((m) => m.Sources));
export const CourseHome = page(() => import("./CourseHome").then((m) => m.CourseHome));
export const Courses = page(() => import("./Courses").then((m) => m.Courses));
export const QuizHub = page(() => import("./QuizHub").then((m) => m.default));
export const Assessments = page(() => import("./Assessments").then((m) => m.default));
export const AIWorkspace = page(() => import("./AIWorkspace").then((m) => m.default));
export const ActivityPage = page(() => import("./ActivityPage").then((m) => m.default));
export const SettingsPage = page(() => import("./SettingsPage").then((m) => m.default));
