import { Fragment } from "react";
import { PLOT_LIMIT, plotCoordinate } from "./formats";

const ticks = Array.from({ length: 2 * PLOT_LIMIT + 1 }, (_, index) => index - PLOT_LIMIT);
type Point = { x: number; y: number };
const position = (value: number) => (value + PLOT_LIMIT) * 100 / (2 * PLOT_LIMIT);

function Plot({ points, place, label }: {
  points: Point[];
  place?: (point: Point) => void;
  label: string;
}) {
  return (
    <div className="coordinate-plot" role="img" aria-label={label}>
      <div className="coordinate-grid" data-interactive={place ? true : undefined} onClick={place && ((event) => {
        const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
        const cell = (offset: number, size: number) => Math.round(
          Math.max(0, Math.min(1, offset / size)) * 2 * PLOT_LIMIT - PLOT_LIMIT,
        );
        place({ x: cell(event.clientX - left, width), y: -cell(event.clientY - top, height) });
      })}>
        {ticks.map((tick) => (
          <Fragment key={tick}>
            <span className="coordinate-tick x" aria-hidden="true" style={{ left: `${position(tick)}%` }}>{tick}</span>
            <span className="coordinate-tick y" aria-hidden="true" style={{ top: `${position(-tick)}%` }}>{tick}</span>
          </Fragment>
        ))}
        {points.map(({ x, y }, index) => <span key={index} className="coordinate-dot" aria-hidden="true"
          style={{ left: `${position(x)}%`, top: `${position(-y)}%` }} />)}
      </div>
    </div>
  );
}

export default function PlotPoints({ count, values, change, label }: {
  count: number;
  values: string[];
  change?: (values: string[]) => void;
  label: string;
}) {
  const rows = Array.from({ length: count }, (_, index) => {
    const x = plotCoordinate(values[index * 2]), y = plotCoordinate(values[index * 2 + 1]);
    return x === undefined || y === undefined ? undefined : { x, y };
  });
  const set = (entries: [number, string][]) => {
    const next = Array.from({ length: count * 2 }, (_, index) => values[index] ?? "");
    for (const [index, value] of entries) next[index] = value;
    change?.(next.some((value) => value.trim()) ? next : []);
  };
  const place = change && ((point: Point) => {
    const existing = rows.findIndex((row) => row?.x === point.x && row.y === point.y);
    if (existing >= 0) return set([[existing * 2, ""], [existing * 2 + 1, ""]]);
    const empty = rows.indexOf(undefined);
    if (empty >= 0) set([[empty * 2, String(point.x)], [empty * 2 + 1, String(point.y)]]);
  });
  const points = rows.filter((row): row is Point => row !== undefined);
  const description = points.map(({ x, y }) => `(${x}, ${y})`).join(", ");
  return (
    <div>
      <Plot points={points} place={place}
        label={`${label}. Coordinates from −${PLOT_LIMIT} to ${PLOT_LIMIT}. ${description || "No points plotted."}`} />
      {change && <p className="muted small">Select grid intersections or enter coordinates. Select a plotted point again to clear it.</p>}
      {rows.map((_, row) => (
        <div className="row wrap" key={row}>
          {["X", "Y"].map((axis, column) => {
            const index = row * 2 + column;
            return (
              <label key={axis}>Point {row + 1} {axis}
                <input inputMode="numeric" value={values[index] ?? ""} readOnly={!change}
                  onChange={(event) => set([[index, event.target.value]])} />
              </label>
            );
          })}
        </div>
      ))}
    </div>
  );
}
