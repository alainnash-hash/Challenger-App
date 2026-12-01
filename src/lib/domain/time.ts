import { z } from "zod";

const instantSchema = z.iso.datetime({ offset: true });
const localDateSchema = z.iso.date();

export function toLocalDate(isoInstant: string, timeZone: string): string {
  if (!instantSchema.safeParse(isoInstant).success) {
    throw new RangeError("Expected an ISO instant with an explicit UTC offset.");
  }
  if (typeof timeZone !== "string" || !timeZone.trim()) {
    throw new RangeError("A time zone is required.");
  }

  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(isoInstant));
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new RangeError("Could not determine the local calendar date.");
  }
  return `${year.padStart(4, "0")}-${month}-${day}`;
}

export function weekStartFor(localDate: string): string {
  if (!localDateSchema.safeParse(localDate).success) {
    throw new RangeError("Expected a valid local date in YYYY-MM-DD format.");
  }

  // UTC is used only for calendar arithmetic, after conversion to the gym's date.
  // This keeps the calculation independent of the host's timezone and DST shifts.
  const date = new Date(`${localDate}T00:00:00.000Z`);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  return date.toISOString().slice(0, 10);
}
