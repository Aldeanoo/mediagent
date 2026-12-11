import { CalendarEntry } from "@mos/schemas";
import { z } from "zod";

export const EventFields = CalendarEntry.pick({ date: true, platform: true, status: true })
  .extend({ title: z.string().trim().min(1).max(120), contentId: CalendarEntry.shape.contentId.optional() });
export type EventFields = z.infer<typeof EventFields>;

const LocalEvent = EventFields.omit({ contentId: true }).extend({ id: z.uuid() });
export type LocalEvent = z.infer<typeof LocalEvent>;

function storageKey(businessId: string) {
  return `mos.calendar-local.v1.${businessId}`;
}

export function readLocalEvents(businessId: string): LocalEvent[] {
  try {
    return z.array(LocalEvent).parse(JSON.parse(localStorage.getItem(storageKey(businessId)) ?? "[]"));
  } catch {
    return [];
  }
}

export function writeLocalEvent(businessId: string, id: string, fields: EventFields | null) {
  const prior = readLocalEvents(businessId);
  const items = prior.filter((item) => item.id !== id);
  if (fields) items.push(LocalEvent.parse({ ...fields, id }));
  localStorage.setItem(storageKey(businessId), JSON.stringify(items));
  return items;
}

export function dateKey(date: Date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function timeKey(date: Date) {
  return [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
}

export function dateAtOffset(date: Date, offset: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

export function dateRange(cursor: Date, weekly: boolean) {
  const first = weekly ? cursor : new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const length = weekly ? 7 : Math.ceil((offset + new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()) / 7) * 7;
  return Array.from({ length }, (_, index) => dateAtOffset(first, index - offset));
}

export function localDateTime(day: string, time: string) {
  const date = new Date(`${day}T${time}`);
  return Number.isNaN(date.valueOf()) || dateKey(date) !== day || timeKey(date) !== time ? null : date.toISOString();
}

