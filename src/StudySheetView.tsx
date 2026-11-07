import { useMemo, useRef } from "react";
import { download } from "./storage";
import { renderStudySheetHtml, validateStudySheet, type StudySheet } from "./study-sheet";

// Shows a study sheet exactly as the PDF looks. The sheet renders into a sandboxed
// iframe (no scripts, own styles), so app CSS cannot change it and its CSS cannot leak.
export function StudySheetView({ sheet }: { sheet: StudySheet }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { html, error } = useMemo(() => {
    try {
      return { html: renderStudySheetHtml(sheet), error: "" };
    } catch (e) {
      return { html: "", error: (e as Error).message };
    }
  }, [sheet]);
  if (error) return <p role="alert" className="error">{error}</p>;
  const stem = sheet.id.replace(/[^a-z0-9-]+/gi, "-").slice(0, 60) || "study-sheet";
  return (
    <section className="panel" aria-label="Study sheet">
      <div className="row wrap">
        <button className="primary" onClick={() => frame.current?.contentWindow?.print()}>
          Print or save as PDF
        </button>
        <button onClick={() => download(stem + ".html", html, "text/html")}>Download HTML</button>
        <button onClick={() => download(stem + ".sheet.json", JSON.stringify(sheet, null, 2))}>Download sheet data</button>
      </div>
      <p className="muted small">
        {sheet.questions.length} questions · Source: {sheet.source.label}
      </p>
      <iframe
        ref={frame}
        title={sheet.title}
        sandbox="allow-same-origin allow-modals"
        srcDoc={html}
        style={{ width: "100%", height: "70vh", border: "1px solid var(--line, #ccc)", borderRadius: 6, background: "#fff" }}
      />
    </section>
  );
}

// Reads a sheet file the learner chose. Returns the sheet or throws a readable error.
export async function readSheetFile(file: File): Promise<StudySheet> {
  if (file.size > 5_000_000) throw new Error("Study sheet files must be under 5 MB.");
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  const errs = validateStudySheet(data);
  if (errs.length) throw new Error("Not a valid study sheet: " + errs.slice(0, 4).join("; "));
  return data as StudySheet;
}
