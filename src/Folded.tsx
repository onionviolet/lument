import { useState, type ReactNode } from "react";

/** Closed unless there was something in it at the start. After that only a press opens or closes it, so filling a field in never folds it away. */
export function Folded({ summary, start = false, className, children }: { summary: ReactNode; start?: boolean; className?: string; children: ReactNode }) {
  const [open] = useState(start);
  return <details className={className} open={open}><summary>{summary}</summary>{children}</details>;
}
