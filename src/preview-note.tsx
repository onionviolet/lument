// Quiet line under a text preview that was cut short. Counts are characters
// as stored (JS string length), so they match what the preview slices.
export function previewNote(total: number, shown: number): string {
  if (!(total > shown) || !(shown >= 0)) return "";
  const n = (value: number) => value.toLocaleString("en-US");
  return `Showing the first ${n(shown)} of ${n(total)} characters. The whole file is kept.`;
}

export function PreviewNote({ total, shown }: { total: number; shown: number }) {
  const note = previewNote(total, shown);
  return note ? <p className="muted small preview-note">{note}</p> : null;
}
