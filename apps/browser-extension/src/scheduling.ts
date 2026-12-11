import type { DailySlot } from "./state.ts";

export const DAY_MS = 24 * 60 * 60 * 1000;
const JITTER_MINUTES = 15;

export function localDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
}

export function nextDailySlot(time: string, now: Date, completedDay = "", random = Math.random): DailySlot {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  for (let offset = -1; ; offset += 1) {
    const nominal = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hours, minutes);
    const day = localDay(nominal);
    if (day <= completedDay || nominal.getTime() < now.getTime() - JITTER_MINUTES * 60_000) continue;
    const jitter = Math.floor(random() * (2 * JITTER_MINUTES + 1)) - JITTER_MINUTES;
    const when = nominal.getTime() + jitter * 60_000;
    if (when > now.getTime()) return { day, time, when };
  }
}
