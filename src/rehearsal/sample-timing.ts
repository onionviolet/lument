import type { CourseFile } from "./course-file";

// Offer only missing comparison times. The learner owns the surrounding
// course, including any rewritten explanations and reordered choices.
export function sampleTimingUpdate(saved: CourseFile, sample: CourseFile) {
  if (saved.id !== sample.id || saved.provenance !== "synthetic") return;
  const original = sample.lessons.find(l => l.id === "timing");
  const lesson = saved.lessons.find(l => l.id === "timing");
  if (original?.kind !== "choice" || lesson?.kind !== "choice" ||
      lesson.model.kind !== "timing" || lesson.source !== original.source) return;
  let count = 0;
  const questions = lesson.questions.map(q => {
    if (q.timing) return q;
    const match = original.questions.find(item => item.id === q.id);
    if (!match?.timing || match.prompt !== q.prompt || match.key !== q.key ||
        match.options.length !== q.options.length || !q.options.every(o =>
          match.options.some(other => other.id === o.id && other.label === o.label && other.setting === o.setting))) return q;
    count++;
    return { ...q, timing: match.timing };
  });
  if (!count) return;
  const lessons = saved.lessons.map(item => item === lesson ? { ...lesson, questions } : item);
  return { file: { ...saved, lessons }, count };
}
