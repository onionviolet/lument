/** Move by local dates. A clock change can make a calendar day 23 or 25 hours. */
export function localDay(time: number, offset = 0): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

export function calendarDaysBetween(start: number, end: number): number {
  return Math.round((localDay(end) - localDay(start)) / 86_400_000);
}
