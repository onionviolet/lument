import { Download } from "lucide-react";
import { saveFile } from "./storage";
import { ExportStatus, useExportBusy, useExportJob } from "./ExportStatus";
import { progressCsv, type ProgressRow, type ReportGroup } from "./progress-report";

// Counts with denominators for each topic. A percentage shows only once there are enough
// attempts; there is no level, ability score or pass prediction.
export default function ProgressTable({
  rows,
  group,
  caption,
}: {
  rows: ProgressRow[];
  group: ReportGroup;
  caption: string;
}) {
  const job = useExportJob({ cancelledMessage: "Progress report save cancelled. Nothing was saved." });
  const busy = useExportBusy(job);
  const save = () =>
    job.run(async (ctx) => {
      ctx.saving();
      try {
        const out = await saveFile(
          `lumen-progress-by-${group}.csv`,
          new Blob([progressCsv(rows, group)], { type: "text/csv" }),
        );
        return out === "saved"
          ? { kind: "done", message: "Progress report saved." }
          : { kind: "cancelled", message: "Progress report save cancelled. Nothing was saved." };
      } catch (e) {
        return { kind: "failed", message: `The progress report could not be saved: ${(e as Error).message}` };
      }
    });
  if (!rows.length) return <p className="muted">{caption}: nothing to show yet.</p>;
  return (
    <>
      <table className="quiz-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Topic</th>
            <th scope="col">Questions seen</th>
            <th scope="col">Correct of attempts</th>
            <th scope="col">Accuracy</th>
            <th scope="col">Last practiced</th>
            <th scope="col">Evidence</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.label}</th>
              <td>{r.seenItems} of {r.items}</td>
              <td>{r.correct} of {r.attempts}</td>
              <td>{r.accuracy === undefined ? "Not enough attempts" : `${r.accuracy}%`}</td>
              <td>{r.lastSeen !== undefined ? new Date(r.lastSeen).toLocaleDateString() : "Never"}</td>
              <td>{r.band}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button aria-disabled={busy} onClick={() => !busy && void save()}>
        <Download size={16} /> Download {group} report (CSV)
      </button>
      <ExportStatus job={job} label="progress report" onRetry={() => void save()} />
    </>
  );
}
