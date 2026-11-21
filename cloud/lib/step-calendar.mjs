export const STEP_TIME_ZONE = "America/New_York";
const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: STEP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
function parts(date) {
  return Object.fromEntries(formatter.formatToParts(date).filter(p => p.type !== "literal").map(p => [p.type, Number(p.value)]));
}
function key(date) {
  const p = parts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
function shift(day, days) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function midnight(day) {
  const target = Date.parse(`${day}T00:00:00Z`);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess));
    guess += target - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  return new Date(guess).toISOString();
}
/** Calendar boundaries, not fixed 24-hour durations: DST days can be 23/25 h. */
export function stepPeriods(now = new Date()) {
  const day = key(now);
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  const weekStart = shift(day, -((weekday + 6) % 7));
  return {
    timeZone: STEP_TIME_ZONE,
    today: { date: day, startAt: midnight(day), endAt: midnight(shift(day, 1)) },
    week: { startDate: weekStart, endDate: shift(weekStart, 6), startAt: midnight(weekStart), endAt: midnight(shift(weekStart, 7)) },
  };
}
export function legacyEspBoot(sessionId) {
  const match = /^avr-[0-9a-f]{8}-([0-9a-f]{16})-\d+$/i.exec(sessionId);
  return match ? `esp-${match[1].toLowerCase()}` : null;
}
