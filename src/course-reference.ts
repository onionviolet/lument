import type { Course } from "./model";

export const courseLink = (course: Course) =>
  `[Course: ${course.title.replace(/[\[\]\n]/g, " ")}](#course=${encodeURIComponent(course.id)})`;
