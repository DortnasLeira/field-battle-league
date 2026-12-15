import { test, expect } from "@playwright/test";
import { validatePaymentReturnUrl } from "../src/lib/paymentReturnUrl";

const origin = "https://field-battle-league.lovable.app";

test("Booking and subscription checkout preserve the approved session placeholder", () => {
  const value = `${origin}/checkout/return?session_id={CHECKOUT_SESSION_ID}&kind=booking`;
  expect(validatePaymentReturnUrl(value, "/checkout/return")).toBe(value);
});

test("Billing portal returns only to the approved PRO page", () => {
  expect(validatePaymentReturnUrl(`${origin}/pro`, "/pro")).toBe(`${origin}/pro`);
  expect(() => validatePaymentReturnUrl(`${origin}/checkout/return`, "/pro")).toThrow();
});

test("Editor preview checkout remains allowed", () => {
  const value = "https://id-preview--f03d0180-c43f-47ba-9b22-a8b83db1125d.lovable.app/checkout/return?session_id={CHECKOUT_SESSION_ID}";
  expect(validatePaymentReturnUrl(value, "/checkout/return")).toBe(value);
});

for (const destination of [
  "https://evil.example/checkout/return",
  "https://field-battle-league.lovable.app.evil.example/checkout/return",
  "https://field-battle-league.lovable.app@evil.example/checkout/return",
  "https://user:password@field-battle-league.lovable.app/checkout/return",
  "http://field-battle-league.lovable.app/checkout/return",
  "https://field-battle-league.lovable.app:444/checkout/return",
  "//field-battle-league.lovable.app/checkout/return",
  `${origin}/auth`,
  `${origin}/checkout/return\n`,
  "https://evil.example\\@field-battle-league.lovable.app/checkout/return",
]) {
  test(`Rejects unsafe payment destination: ${JSON.stringify(destination)}`, () => {
    expect(() => validatePaymentReturnUrl(destination, "/checkout/return")).toThrow();
  });
}

test("Local payment returns cannot be used in production", () => {
  const value = "http://localhost:8080/checkout/return";
  expect(() => validatePaymentReturnUrl(value, "/checkout/return")).toThrow();
  expect(validatePaymentReturnUrl(value, "/checkout/return", true)).toBe(value);
});

test("Portal cannot return to an external origin", () => {
  expect(() => validatePaymentReturnUrl("https://evil.example/pro", "/pro")).toThrow();
});