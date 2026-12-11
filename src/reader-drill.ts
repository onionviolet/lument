import type { Session } from "./model";

export type ReaderDrillPlace = {
  folder: string;
  path: string;
  courseId?: string;
  scroll: number;
  section?: string;
  sectionTop?: number;
};

const key = "lumen.reader-drill.places.v1";
let current: Record<string, ReaderDrillPlace> = {};

function places(): Record<string, ReaderDrillPlace> {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && typeof saved === "object" && !Array.isArray(saved)) return { ...saved, ...current };
    }
  } catch { /* The current tab still has its return locations. */ }
  return current;
}

export function readerDrillPlace(sessionId: string) {
  const place = places()[sessionId];
  if (typeof place?.folder === "string" && typeof place.path === "string" &&
      Number.isFinite(place.scroll) && place.scroll >= 0) return place;
}

export function saveReaderDrillPlace(sessionId: string, place: ReaderDrillPlace) {
  try {
    const saved = places();
    delete saved[sessionId];
    current = Object.fromEntries([...Object.entries(saved), [sessionId, place]].slice(-24));
    localStorage.setItem(key, JSON.stringify(current));
  } catch { /* The linked reader still retains its most recent section. */ }
}

export function findReaderDrill(sessions: Session[], folder: string, path: string) {
  const saved = places();
  return sessions.find((session) =>
    !session.done && saved[session.id]?.folder === folder && saved[session.id]?.path === path);
}
