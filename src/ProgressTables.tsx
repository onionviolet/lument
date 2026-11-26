import { Download } from "lucide-react";
import { download } from "./storage";
import { progressCsv, type ProgressRow, type ReportGroup } from "./progress-report";

// Counts with denominators for each topic. A percentage shows only once there are enough
// attempts; there is no level, ability score or pass prediction.
export default function ProgressTable({
  rows,
  group,
  caption,
  notify,
}: {
  rows: ProgressRow[];
  group: ReportGroup;
  caption: string;
  notify: (m: string) => void;
}) {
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
      <button
        onClick={async () => {
          const ok = await download(
            `lumen-progress-by-${group}.csv`,
            new Blob([progressCsv(rows, group)], { type: "text/csv" }),
          );
          notify(ok ? "Progress report saved." : "Progress report save cancelled or failed.");
        }}
      >
        <Download size={16} /> Download {group} report (CSV)
      </button>
    </>
  );
}
