// Reading preferences for each linked lesson folder, on this device only.
// They are UI preferences, not learner records, so backups leave them out.
export type ReaderTheme = "app" | "light" | "sepia" | "dark";
export type ReaderPrefs = { size: number; theme: ReaderTheme; paragraphFocus: boolean };

const key = "lumen.folder-reader.prefs.v1";
const legacySize = "lumen.folder-reader.size";
export const sizeRange = { min: 18, max: 38, initial: 25 };
const themes: ReaderTheme[] = ["app", "light", "sepia", "dark"];

function all(): Record<string, Partial<ReaderPrefs>> {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

const validSize = (value: unknown): value is number =>
  typeof value === "number" && value >= sizeRange.min && value <= sizeRange.max;

export function readerPrefs(folder: string): ReaderPrefs {
  const saved = all()[folder] ?? {};
  let fallback: number = sizeRange.initial;
  try {
    // The size chosen before per-folder preferences existed seeds every folder.
    const legacy = Number(localStorage.getItem(legacySize));
    if (validSize(legacy)) fallback = legacy;
  } catch {
    // Use the default size.
  }
  return {
    size: validSize(saved.size) ? saved.size : fallback,
    theme: themes.includes(saved.theme as ReaderTheme) ? (saved.theme as ReaderTheme) : "app",
    paragraphFocus: saved.paragraphFocus === true,
  };
}

export function saveReaderPrefs(folder: string, prefs: ReaderPrefs) {
  try {
    const next = all();
    delete next[folder];
    next[folder] = prefs;
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(next).slice(-50))));
  } catch {
    // Preferences are a convenience; reading works without storage.
  }
}
