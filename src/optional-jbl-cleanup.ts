import type { Workspace } from './model';

// A narrow cleanup for the optional generated intake, with ordinary Undo and backup recovery.
// Original sources and frozen learner history are never deleted.
export function optionalJblCleanup(w: Workspace) {
  const candidates = w.courses.filter(c => /^jb12-ch\d{2}:written-course$/.test(c.id) &&
    /^EMT \| JBL chapter \d{2} \| Written case review$/.test(c.title));
  const removable = candidates.filter(c =>
    !c.objectives.some(o => o.introduced || o.studied) &&
    !w.evidence.some(e => e.courseId === c.id || c.objectives.some(o => o.id === e.objectiveId)) &&
    !(w.questionCollections || []).some(collection => collection.items.some(q => c.objectives.some(o => o.id === q.objectiveId))) &&
    !(w.artifacts || []).some(a => a.context.some(x => x.id === c.id || c.objectives.some(o => x.id === o.id))));
  const courseIds = new Set(removable.map(c => c.id));
  const setIds = new Set(removable.flatMap(c => c.objectives.map(o => o.setId)));
  const courses = w.courses.filter(c => !courseIds.has(c.id));
  const archive = w.sets.filter(s => /^jb12-ch\d{2}:written-set$/.test(s.id) && setIds.has(s.id) &&
    !courses.some(c => c.objectives.some(o => o.setId === s.id)));
  const archivedIds = new Set(archive.map(s => s.id));
  const sets = w.sets.filter(s => !archivedIds.has(s.id));
  const folders = w.folders.filter(f => f.id !== 'jbl-rest-20261026:folder' || sets.some(s => s.folderId === f.id));
  const guideId = 'emt:exam-focus-20261026';
  const notes = removable.length && !w.notes.some(n => n.id === guideId) ? [...w.notes, {
    id:guideId, title:'EMT | Start here | Exam-focused practice',
    body:'Start with Question collections → EMT | Guideline category sorting | Set 1. Use practice for placement feedback or a test for feedback after submission.\n\nUse the JBL guideline repair sets for updated decisions and reviewed chapter questions for course concepts. Each question keeps its answer explanations and source references.\n\nOriginal chapter sources and held questions remain in Sources & notes and the separate HOLD drafts. Held items are not scored practice.\n\nLong written-response rubrics were removed from active courses and decks at your request. Saved study history remains. The cleanup recovery backup retains the removed material. New written-response practice is low priority.',
    created:Date.now(),updated:Date.now(),authorship:'AI draft' as const,reviewed:false
  }] : w.notes;
  return { workspace:{...w, courses, sets, folders, notes}, courses:removable.length,
    tasks:removable.reduce((n,c)=>n+c.objectives.length,0), decks:archive.filter(s=>!s.archived).length,
    cards:archive.reduce((n,s)=>n+s.cards.length,0), protected:candidates.length-removable.length };
}

// The inspected CS deck holds marking guidance, not short retrieval answers.
// Keep the coding course/activities and preserve the exact guidance as reference prose.
export function csRubricCleanup(w: Workspace) {
  const deck = w.sets.find(s => s.id === 'cs-written-20261025:set' &&
    s.title === 'CS | Written explanation and code construction');
  const noteId = 'cs-written-20261025:reference';
  if (!deck || w.notes.some(n => n.id === noteId)) return {workspace:w, cards:0};
  const course = w.courses.find(c => c.objectives.some(o => o.setId === deck.id));
  const body = 'Reference guidance for coding practice, not a flashcard deck. Use the coding activities to write, trace and explain programs. These are agent-authored practice rubrics, not instructor-confirmed grading.\n\n' +
    (course ? `[Course: ${course.title}](#course=${encodeURIComponent(course.id)})\n\n` : '') +
    deck.cards.map(c => `## ${c.term}\n\n${c.definition}`).join('\n\n');
  return {cards:deck.cards.length, workspace:{...w,
    sets:w.sets.filter(s=>s.id!==deck.id),
    notes:[...w.notes,{id:noteId,title:'CS | Coding practice | Reference guidance',body,
      created:Date.now(),updated:Date.now(),authorship:'AI draft' as const,reviewed:false}]
  }};
}
