import { describe, expect, it } from "vitest";
import { toLocalDate, weekStartFor } from "./time";

const gymTimeZone = "Australia/Sydney";

describe("gym calendar dates", () => {
  it("maps Sunday 13:30Z to Monday during Sydney daylight saving", () => {
    expect(toLocalDate("2026-12-06T13:30:00Z", gymTimeZone)).toBe("2026-12-07");
  });

  it("keeps Sunday 13:30Z on Sunday during Sydney standard time", () => {
    expect(toLocalDate("2026-06-07T13:30:00Z", gymTimeZone)).toBe("2026-06-07");
  });

  it("keeps a Sunday 23:59 check-in in the ending week", () => {
    const localDate = toLocalDate("2026-12-06T23:59:00+11:00", gymTimeZone);
    expect(localDate).toBe("2026-12-06");
    expect(weekStartFor(localDate)).toBe("2026-11-30");
  });

  it.each([
    ["2026-10-03T15:59:59Z", "2026-10-04", "2026-09-28"],
    ["2026-10-03T16:00:00Z", "2026-10-04", "2026-09-28"],
    ["2026-10-04T12:59:59Z", "2026-10-04", "2026-09-28"],
    ["2026-10-04T13:00:00Z", "2026-10-05", "2026-10-05"],
    ["2026-04-04T15:59:59Z", "2026-04-05", "2026-03-30"],
    ["2026-04-04T16:00:00Z", "2026-04-05", "2026-03-30"],
    ["2026-04-05T13:59:59Z", "2026-04-05", "2026-03-30"],
    ["2026-04-05T14:00:00Z", "2026-04-06", "2026-04-06"],
  ])("maps DST boundary %s to the correct local date and week", (instant, date, week) => {
    const localDate = toLocalDate(instant, gymTimeZone);
    expect(localDate).toBe(date);
    expect(weekStartFor(localDate)).toBe(week);
  });

  it("uses the supplied timezone rather than a fixed gym offset", () => {
    expect(toLocalDate("2026-12-06T13:30:00Z", "UTC")).toBe("2026-12-06");
    expect(toLocalDate("2026-12-06T13:30:00Z", gymTimeZone)).toBe("2026-12-07");
  });

  it.each(["", "not-an-instant", "2026-12-06T13:30:00", "2026-02-30T12:00:00Z"])(
    "rejects invalid or timezone-free instants (%s)",
    (instant) => {
      expect(() => toLocalDate(instant, gymTimeZone)).toThrow(RangeError);
    },
  );

  it.each(["", "Invalid/Zone"])("rejects an invalid timezone (%s)", (zone) => {
    expect(() => toLocalDate("2026-12-06T13:30:00Z", zone)).toThrow(RangeError);
  });
});

describe("Monday week starts", () => {
  it.each([
    ["2026-12-07", "2026-12-07"],
    ["2026-12-13", "2026-12-07"],
    ["2026-01-01", "2025-12-29"],
    ["2024-02-29", "2024-02-26"],
  ])("maps %s to %s", (date, monday) => {
    expect(weekStartFor(date)).toBe(monday);
  });

  it.each(["", "2026-02-30", "2026-12-07T00:00:00Z", "07/12/2026"])(
    "rejects invalid local calendar dates (%s)",
    (date) => {
      expect(() => weekStartFor(date)).toThrow(RangeError);
    },
  );
});
