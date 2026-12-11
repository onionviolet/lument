import { startRun, type ChoiceFormat } from "../assessment";
import { originsOf, type Placed } from "../emt";
import { FORMATS, formatsWhere } from "../formats";
import type { Course, Workspace } from "../model";
import { buildLearnerPractice, matchingPractice } from "../quiz-practice";
import { captureSpot } from "./drill";

export function courseQuestionTypes(w: Workspace, courseId: string) {
  const byType = new Map<ChoiceFormat, Placed[]>();
  for (const item of matchingPractice(w, { courseId })) {
    const entries = byType.get(item.q.format);
    if (entries) entries.push(item);
    else byType.set(item.q.format, [item]);
  }
  return formatsWhere(() => true).flatMap(format => {
    const questions = byType.get(format);
    return questions ? [{ format, questions }] : [];
  });
}

export function captureTypeSpot(reader: HTMLElement) {
  const top = reader.getBoundingClientRect().top;
  const anchor = [...reader.querySelectorAll<HTMLElement>(".desk-type-anchor")]
    .find(el => el.getBoundingClientRect().bottom > top);
  return anchor && captureSpot(reader, anchor);
}

export function typePracticeCollectionId(courseId: string, format: ChoiceFormat) {
  return `quiz:question-types:course:${courseId}:${format}`;
}

export function startTypePractice(w: Workspace, course: Course, format: ChoiceFormat) {
  const built = buildLearnerPractice(w, { courseId: course.id, format }, 3);
  const items = built.items.map(p => p.q);
  const time = Date.now();
  return startRun(w, {
    id: typePracticeCollectionId(course.id, format), title: FORMATS[format].label, items, updated: time,
  }, "practice", items, 0, time, { origins: originsOf(built.items), profile: built.profile });
}
