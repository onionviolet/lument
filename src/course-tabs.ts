// The course page's sections. A course with a study guide opens on Guide; one
// without keeps Overview. Older tab names (saved per device in navigation and
// used by older links) map onto the five sections so nothing lands nowhere.
export type CourseTab = "Guide" | "Overview" | "Readings" | "Cards" | "Quizzes" | "More";

export const courseTabsFor = (hasGuide: boolean): CourseTab[] =>
  [hasGuide ? "Guide" : "Overview", "Readings", "Cards", "Quizzes", "More"];

const legacy: Record<string, CourseTab> = {
  "Reading schedule": "Readings",
  "Sources & notes": "Readings",
  "Practice & questions": "Quizzes",
  "Lessons & artifacts": "More",
  Websites: "More",
};

// Every name a course tab has had, for validating saved navigation.
export const knownCourseTabs = new Set<string>([
  "Guide", "Overview", "Readings", "Cards", "Quizzes", "More", ...Object.keys(legacy),
]);

export function courseTab(tab: string | undefined, hasGuide: boolean): CourseTab {
  const name = tab ? legacy[tab] ?? tab : "";
  if (name === "Readings" || name === "Cards" || name === "Quizzes" || name === "More") return name;
  // Guide and Overview are the same slot: the course's home.
  return hasGuide ? "Guide" : "Overview";
}
