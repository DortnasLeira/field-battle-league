import { expect, test } from "@playwright/test";
import { nextWeeklySlot } from "../src/lib/weeklyBooking";

test("suggests the following week in São Paulo, even when the booking is still upcoming", () => {
  expect(
    nextWeeklySlot(Date.parse("2027-02-05T23:30:00-03:00"), Date.parse("2027-02-01T12:00:00Z")),
  ).toEqual({ date: "2027-02-12", time: "23:30" });
});

test("keeps today's occurrence only while the original hour is still ahead", () => {
  const previous = Date.parse("2027-01-08T19:30:00-03:00");
  expect(nextWeeklySlot(previous, Date.parse("2027-02-05T19:29:00-03:00"))).toEqual({
    date: "2027-02-05",
    time: "19:30",
  });
  expect(nextWeeklySlot(previous, Date.parse("2027-02-05T19:30:00-03:00"))).toEqual({
    date: "2027-02-12",
    time: "19:30",
  });
});
