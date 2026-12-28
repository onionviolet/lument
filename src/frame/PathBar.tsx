// Where you are, how to go up one level, and the pages beside this one.
import { Fragment, type ReactNode } from "react";
import { CornerLeftUp } from "lucide-react";
import { up, type Goal, type Step } from "./places";
import type { Navigation } from "../course-workspace";

export interface Beside { label: string; options: { id: string; label: string; warm?: string }[]; value: string; pick: (id: string) => void }
export function PathBar({ steps, here, enabled, open, beside, children }: { steps: Step[]; here: Navigation; enabled: boolean; open: (to: Goal) => void; beside?: Beside; children?: ReactNode }) {
  const above = up(steps, here), last = steps.length - 1;
  // A phone has room for two names: what you are in, and the course or part it belongs to.
  const owner = last > 1 && steps[0].label === "Courses" ? 1 : 0;
  return <div className="path-bar" data-beside={beside ? "" : undefined}>
    <nav className="trail" aria-label="You are here">
      {above && <button className="strip-button path-up" aria-label={"Up to " + above.label} data-keys="⌘↑" disabled={!enabled} onClick={() => open(above.go!)}><CornerLeftUp size={15} aria-hidden /></button>}
      <ol role="list">{steps.map((s, i) => <Fragment key={i}>
        {i > 0 && <li className="path-gap" aria-hidden data-wide={i !== last || undefined}>/</li>}
        <li data-last={i === last || undefined} data-wide={(i !== last && i !== owner) || undefined}>{s.go ? <button disabled={!enabled} onClick={() => open(s.go!)}>{s.label}</button> : <span aria-current={i === last ? "page" : undefined}>{s.label}</span>}</li>
      </Fragment>)}</ol>
    </nav>
    {beside && <div className="beside" role="group" aria-label={beside.label}>{beside.options.map((o) => <button key={o.id} data-warm-page={o.warm} aria-pressed={o.id === beside.value} onClick={() => beside.pick(o.id)}>{o.label}</button>)}</div>}
    <div className="path-end" id="bar-end">{children}</div>
  </div>;
}
