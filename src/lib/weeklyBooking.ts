const day = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function nextWeeklySlot(starts: number, now = Date.now()) {
  const date = new Date(day.format(starts) + "T00:00:00Z");
  const time = clock.format(starts);
  const today = day.format(now);
  const daysElapsed = (Date.parse(today) - date.getTime()) / 86_400_000;
  date.setUTCDate(date.getUTCDate() + Math.max(1, Math.ceil(daysElapsed / 7)) * 7);
  if (date.toISOString().startsWith(today) && time <= clock.format(now)) {
    date.setUTCDate(date.getUTCDate() + 7);
  }
  return { date: date.toISOString().slice(0, 10), time };
}
