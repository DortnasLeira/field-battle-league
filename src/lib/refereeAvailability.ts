const dayNames: Record<string, string> = { sun: "Dom", mon: "Seg", tue: "Ter", wed: "Qua", thu: "Qui", fri: "Sex", sat: "Sáb" };
const weekdayIds = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function dayLabel(day: string) {
  return dayNames[day] || new Date(day + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}
export function localDate(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
export function availableOn(days: string[], date: string) {
  return days.includes(date) || days.includes(weekdayIds[new Date(date + "T12:00:00").getDay()]);
}
