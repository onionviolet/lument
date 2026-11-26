import type { AIAction, AIConfiguration, Workspace } from "./model";

// Names and labels are shared by saved-data validation and Settings. Optional
// generation prompts and draft parsers stay in the on-demand AI workspace.
export const aiActionTitles: Record<AIAction, string> = {
  annotate: "Draft reading annotations",
  "organize-notes": "Organize selected notes",
  "study-sheet": "Draft illustrated study sheet",
  explain: "Explain",
  hint: "Give a hint",
  question: "Ask me a question",
  feedback: "Advisory feedback",
  improve: "Improve existing material",
  critique: "Find curriculum gaps",
  assessment: "Draft question collection",
  practice: "Draft practice cards",
  course: "Draft a learning path",
};

export function configuration(w: Workspace): AIConfiguration {
  return (
    w.ai || {
      policy: "local-only",
      style: "guided",
      routes: {},
      memory: [],
      providers: [{
        id: "legacy-local", name: "Local model", endpoint: w.preferences.aiEndpoint,
        model: w.preferences.aiModel, adapter: "ollama", locality: "device", capabilities: ["text"],
        enabled: true, permitted: true, contextChars: 24000, cost: 0, quality: 3, latency: 3,
      }],
    }
  );
}
