import { expect, test } from "@playwright/test";
import { canBookAsSportist, canBookForTeam } from "../src/lib/bookingAccess";

test("player and team profiles can book a field", () => {
  expect(canBookAsSportist(["player"])).toBe(true);
  expect(canBookAsSportist(["field", "team"])).toBe(true);
});

test("field, referee and missing profiles cannot book a field", () => {
  expect(canBookAsSportist(["field"])).toBe(false);
  expect(canBookAsSportist(["referee"])).toBe(false);
  expect(canBookAsSportist([])).toBe(false);
});

test("a booking without a team does not require team membership", () => {
  expect(canBookForTeam(undefined, false)).toBe(true);
});

test("a team booking requires membership in that exact team", () => {
  const teamId = "7d8bc2a4-e509-4a52-95a7-e7c1e5ea0820";
  expect(canBookForTeam(teamId, true)).toBe(true);
  expect(canBookForTeam(teamId, false)).toBe(false);
});
