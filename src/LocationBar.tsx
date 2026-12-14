import type { Course, Page } from "./model";
import { courseCode } from "./course-index";
import { courseTab, type CourseTab } from "./course-tabs";

// The course tab that holds each page. Sets and quizzes live on the course's
// practice tab; readings on its sources tab.
export const courseSectionOf: Partial<Record<Page, CourseTab>> = {
  sources: "Readings",
  reader: "More",
  ai: "More",
  quiz: "Quizzes",
  questions: "Quizzes",
  guides: "Guide",
  set: "Cards",
  editor: "Cards",
  setup: "Cards",
  study: "Cards",
  decks: "Cards",
  sets: "Cards",
};
const jumps: CourseTab[] = ["Readings", "Cards", "Quizzes"];

// Course › section › item on every page that belongs to a course, with the
// course's other sections one click away. It replaces the old "← course"
// breadcrumb, which only returned to the last tab.
export function LocationBar({
  course, page, tab, item, enabled, openTab, hasGuide = false, ownTabs = true,
}: {
  course: Course;
  // The course has a study guide, so its home section is Guide.
  hasGuide?: boolean;
  page: Page;
  // The course page's current tab, when page is "courses".
  tab?: string;
  // The open set, source or session, when there is one.
  item?: string;
  enabled: boolean;
  openTab: (course: Course, tab: string) => void;
  // False when the course page shows no tab row of its own (Desk inside the study shelf).
  ownTabs?: boolean;
}) {
  const section = page === "courses" ? courseTab(tab, hasGuide) : courseSectionOf[page] ?? courseTab(undefined, hasGuide);
  return (
    <nav className="course-breadcrumb location-bar" aria-label="You are here">
      <button className="quiet" disabled={!enabled} onClick={() => openTab(course, courseTab(undefined, hasGuide))}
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
      {(page !== "courses" || !ownTabs) && (
        <span className="location-jump" role="group" aria-label="Other course sections">
          {jumps.filter((s) => s !== section).map((s) => (
            <button key={s} className="quiet" disabled={!enabled} onClick={() => openTab(course, s)}>{s}</button>
          ))}
        </span>
      )}
    </nav>
  );
}
