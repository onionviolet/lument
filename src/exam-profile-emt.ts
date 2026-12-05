import { MOCK_MAX, MOCK_MIN, MOCK_MINUTES } from "./emt";
import { UNKNOWN, examProfiles as listProfiles, profileForChoice as forChoice, type ExamProfile } from "./exam-profile";
import type { Workspace } from "./model";

const NREMT = "NREMT EMT cognitive exam, as Lumen's mock exam models it";

// The EMT preset reproduces exactly what the old Practice target encoded and
// nothing more. The exam date and allowed aids were never recorded, so they
// stay unknown until the learner fills them in with a source.
export function emtPreset(now = 0): ExamProfile {
  return {
    id: "exam-profile-emt-nremt",
    title: "EMT · AAOS chapters and NREMT exam tools",
    preset: "emt-nremt",
    window: UNKNOWN,
    durationMinutes: { value: MOCK_MINUTES, from: NREMT },
    aids: UNKNOWN,
    parts: [
      {
        id: "cognitive",
        label: "Cognitive exam",
        format: { value: "mixed-choice", from: NREMT },
        count: { value: MOCK_MAX, from: `${NREMT}: ${MOCK_MIN} to ${MOCK_MAX} items, stopping when the result is decided` },
        points: UNKNOWN,
      },
    ],
    created: now,
    updated: now,
  };
}


// The EMT preset's duration, item count and format describe the mock exam Lumen
// runs (MOCK_MINUTES, MOCK_MAX). They are shown, not edited, so the profile can
// never disagree with the exam it starts.
export const presetFixed = (p: ExamProfile) => p.preset === "emt-nremt";
export const examProfiles = (w: Workspace) => listProfiles(w, emtPreset);
export const profileForChoice = (w: Workspace, choice: string) => forChoice(w, choice, emtPreset);
