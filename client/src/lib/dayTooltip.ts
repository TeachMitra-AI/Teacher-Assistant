// "YYYY-MM-DD" is read and formatted as UTC so the browser's timezone can't move it to another day.
export function dayTooltipText(date: string, count: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  const weekday = day.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const month = day.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${weekday}, ${day.getUTCDate()} ${month} · ${count} ${count === 1 ? 'question' : 'questions'}`;
}
