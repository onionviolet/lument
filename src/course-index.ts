// One lookup from any set, question collection or source to the course that
// owns it, so a page can say which course it belongs to even when it was
// opened from outside the course. Material in no course has no entry.
import type { Course, Workspace } from "./model";
import { alphabeticalCourses, courseResources } from "./course-workspace";

export type CourseIndex = {
  courses: Course[];
  ofSet: Map<string, Course>;
  ofCollection: Map<string, Course>;
  ofSource: Map<string, Course>;
};

// Sample courses count only when every course is a sample, so a learner's own
// course wins a shared set.
export function courseIndex(w: Workspace): CourseIndex {
  const courses = alphabeticalCourses(w.courses.filter((c) => !c.demo || w.courses.every((x) => x.demo)));
  const ofSet = new Map<string, Course>(), ofCollection = new Map<string, Course>(), ofSource = new Map<string, Course>();
  // Explicit filing wins over derived matches.
  for (const course of courses) {
    const filed = new Set(course.questionCollectionIds ?? []);
    for (const c of w.questionCollections || []) if (filed.has(c.id) && !ofCollection.has(c.id)) ofCollection.set(c.id, course);
  }
  for (const course of courses) {
    const r = courseResources(w, course);
    r.sets.forEach((s) => ofSet.has(s.id) || ofSet.set(s.id, course));
    r.collections.forEach((c) => ofCollection.has(c.id) || ofCollection.set(c.id, course));
    r.sources.forEach((s) => ofSource.has(s.id) || ofSource.set(s.id, course));
  }
  return { courses, ofSet, ofCollection, ofSource };
}

// "CHEM 2410 · Organic Chemistry I" → "CHEM 2410". A title without a code
// keeps its first three words.
export function courseCode(course: Pick<Course, "title">) {
  const [code] = course.title.split(" · ");
  return code !== course.title ? code : course.title.split(/\s+/).slice(0, 3).join(" ");
}
