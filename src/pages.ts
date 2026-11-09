import { lazy } from "react";

// Page components load on first visit, so the opening screen does not wait for
// every page's code. App wraps the page area in one Suspense boundary.
export const StudyDecks = lazy(() => import("./StudyDecks"));
export const SetPage = lazy(() => import("./SetPage"));
export const Editor = lazy(() => import("./Editor"));
export const Study = lazy(() => import("./Study"));
export const FolderReader = lazy(() => import("./FolderReader").then((m) => ({ default: m.FolderReader })));
export const Sources = lazy(() => import("./Library").then((m) => ({ default: m.Sources })));
export const CourseHome = lazy(() => import("./CourseHome").then((m) => ({ default: m.CourseHome })));
export const Courses = lazy(() => import("./Courses").then((m) => ({ default: m.Courses })));
export const QuizHub = lazy(() => import("./QuizHub"));
export const Assessments = lazy(() => import("./Assessments"));
export const AIWorkspace = lazy(() => import("./AIWorkspace"));
export const ActivityPage = lazy(() => import("./ActivityPage"));
export const SettingsPage = lazy(() => import("./SettingsPage"));
