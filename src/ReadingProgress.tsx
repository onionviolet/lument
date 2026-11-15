import { assignedReadingProgress } from "./reading-schedule";

// Pages left in one assigned reading, from the page last opened on this device.
// Renders nothing when the scope names no PDF pages.
export function ReadingProgress({ scope, pages, resume }: {
  scope: string;
  pages?: number;
  resume?: number;
}) {
  const progress = pages ? assignedReadingProgress(scope, pages, resume) : undefined;
  if (!progress) return null;
  const { total, left, started } = progress;
  const unit = total === 1 ? "page" : "pages";
  return (
    <div className="reading-progress">
      <span className="reading-progress-bar" aria-hidden>
        <span style={{ width: `${((total - left) / total) * 100}%` }} />
      </span>
      <small>
        {!started
          ? `${total} ${unit}, not started`
          : left === 0
            ? "Past the last assigned page"
            : `${left} of ${total} ${unit} left`}
      </small>
    </div>
  );
}
