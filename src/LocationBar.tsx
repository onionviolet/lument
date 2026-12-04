import type { Course, Page } from "./model";
import { courseCode } from "./course-index";

// The course tab that holds each page. Sets and quizzes live on the course's
// practice tab; readings on its sources tab.
export const courseSectionOf: Partial<Record<Page, string>> = {
  sources: "Sources & notes",
  reader: "Lessons & artifacts",
  ai: "Lessons & artifacts",
  quiz: "Practice & questions",
  questions: "Practice & questions",
  set: "Practice & questions",
  editor: "Practice & questions",
  setup: "Practice & questions",
  study: "Practice & questions",
};
const jumps = ["Sources & notes", "Practice & questions"];

// Course › section › item on every page that belongs to a course, with the
// course's other sections one click away. It replaces the old "← course"
// breadcrumb, which only returned to the last tab.
export function LocationBar({
  course, page, tab, item, enabled, openTab,
}: {
  course: Course;
  page: Page;
  // The course page's current tab, when page is "courses".
  tab?: string;
  // The open set, source or session, when there is one.
  item?: string;
  enabled: boolean;
  openTab: (course: Course, tab: string) => void;
}) {
  const section = page === "courses" ? tab || "Overview" : courseSectionOf[page] ?? "Overview";
  return (
    <nav className="course-breadcrumb location-bar" aria-label="You are here">
      <button className="quiet" disabled={!enabled} onClick={() => openTab(course, "Overview")}
        data-tip={course.title}>
        {courseCode(course)}
      </button>
      <span aria-hidden="true">›</span>
      {page === "courses" && !item ? (
        <span aria-current="page">{section}</span>
      ) : (
        <button className="quiet" disabled={!enabled} onClick={() => openTab(course, section)}>{section}</button>
      )}
      {item && <><span aria-hidden="true">›</span><span aria-current="page" className="location-item">{item}</span></>}
      {/* The course page has its own tab row, so jumps appear only away from it. */}
      {page !== "courses" && (
        <span className="location-jump" role="group" aria-label="Other course sections">
          {jumps.filter((s) => s !== section).map((s) => (
            <button key={s} className="quiet" disabled={!enabled} onClick={() => openTab(course, s)}>{s}</button>
          ))}
        </span>
      )}
    </nav>
  );
}
