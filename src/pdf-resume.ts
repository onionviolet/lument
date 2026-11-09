export type PdfView = "text" | "original";

type PdfResume = {
  page: number;
  view: PdfView;
};

function resumeKey(courseId: string, sourceId: string, revision: string) {
  return (
    "lumen.pdf-resume.v1:" + JSON.stringify([courseId, sourceId, revision])
  );
}

export function readPdfResume(
  courseId: string,
  sourceId: string,
  revision: string,
  pageCount: number,
): PdfResume | undefined {
  try {
    const saved = JSON.parse(
      localStorage.getItem(resumeKey(courseId, sourceId, revision)) ?? "null",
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
) {
  try {
    const key = resumeKey(courseId, sourceId, revision);
    const value = JSON.stringify(resume);
    if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
  } catch {
    // The reader can still navigate if a device cannot store its position.
  }
}
