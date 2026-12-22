export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

export const startOfHour = (date: Date) => new Date(Math.floor(date.getTime() / HOUR_MS) * HOUR_MS);
export const startOfDay = (date: Date) => new Date(Math.floor(date.getTime() / DAY_MS) * DAY_MS);
export const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** "YYYY-MM" of the month before. */
export const previousMonth = (month: string) => isoDay(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1))).slice(0, 7);

/** Start of every complete slot between `from` and `now`, oldest first, at most `limit` of them. */
export function completeSlots(from: Date, now: Date, size: number, limit: number): Date[] {
  const slots: Date[] = [];
  for (let time = Math.floor(from.getTime() / size) * size; time + size <= now.getTime() && slots.length < limit; time += size) {
    slots.push(new Date(time));
  }
  return slots;
}
