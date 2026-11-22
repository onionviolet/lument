export type PdfView = "text" | "original";

type PdfResume = {
  page: number;
  view: PdfView;
};

function resumeKey(courseId: string, sourceId: string, revision: string, assignment?: string) {
  return (
    "lumen.pdf-resume.v1:" + JSON.stringify(assignment ? [courseId, sourceId, revision, assignment] : [courseId, sourceId, revision])
  );
}

export function readPdfResume(
  courseId: string,
  sourceId: string,
  revision: string,
  pageCount: number,
  assignment?: string,
): PdfResume | undefined {
  try {
    const saved = JSON.parse(
      localStorage.getItem(resumeKey(courseId, sourceId, revision, assignment)) ?? "null",
    );
    if (
      saved &&
      Number.isInteger(saved.page) &&
      saved.page > 0 &&
      saved.page <= pageCount &&
      (saved.view === "text" || saved.view === "original")
    )
      return saved;
  } catch {
    // Reading remains available when local navigation storage is unavailable.
  }
}

export function writePdfResume(
  courseId: string,
  sourceId: string,
  revision: string,
  resume: PdfResume,
  assignment?: string,
) {
  try {
    const key = resumeKey(courseId, sourceId, revision, assignment);
    const value = JSON.stringify(resume);
    if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
  } catch {
    // The reader can still navigate if a device cannot store its position.
  }
}

// Zoom is remembered per saved PDF on this device. Fit modes are stored by name.
const zoomKey = (original: string) => "lumen.pdf-zoom.v1:" + original;

export function readPdfZoom(original: string, min: number, max: number) {
  try {
    const saved = localStorage.getItem(zoomKey(original));
    if (saved === "page-width" || saved === "page-fit") return saved;
    const value = Number(saved);
    if (saved && value >= min && value <= max) return String(value);
  } catch {
    // The reader opens at fit width when the setting cannot be read.
  }
}

export function writePdfZoom(original: string, scale: string) {
  try {
    localStorage.setItem(zoomKey(original), scale);
  } catch {
    // Zoom still works for this visit.
  }
}
