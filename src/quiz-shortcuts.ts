export const QUIZ_SHORTCUTS_KEY = "lumen.quiz-shortcuts.v1";

// Device-local preference, following reader preferences' on/off convention.
// Storage restrictions must not prevent studying or changing the current view.
export function readQuizShortcuts(storage?: Pick<Storage, "getItem">) {
  try { return (storage ?? localStorage).getItem(QUIZ_SHORTCUTS_KEY) !== "off"; }
  catch { return true; }
}
export function writeQuizShortcuts(enabled: boolean, storage?: Pick<Storage, "setItem">) {
  try { (storage ?? localStorage).setItem(QUIZ_SHORTCUTS_KEY, enabled ? "on" : "off"); }
  catch { /* The current runner still honors the chosen setting. */ }
}
