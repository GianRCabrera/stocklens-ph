/** Today's date in Manila (YYYY-MM-DD). The PSE trades on Manila time; a
 * UTC date would be a day behind before 8am Manila. */
export function manilaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
