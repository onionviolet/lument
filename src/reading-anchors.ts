export type PassageAnnotation = { quote: string; detail: string };

export function passageMarks(text: string, annotations: PassageAnnotation[]) {
  const matches = annotations
    .flatMap(({ quote, detail }) => {
      const start = quote ? text.indexOf(quote) : -1;
      if (start < 0 || text.indexOf(quote, start + 1) >= 0) return [];
      return [{ start, end: start + quote.length, detail }];
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const marks: typeof matches = [];
  for (const match of matches) {
    if (match.start >= (marks.at(-1)?.end ?? 0)) marks.push(match);
  }
  return marks;
}
