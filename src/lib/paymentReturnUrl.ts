const paymentOrigins = new Set([
  "https://field-battle-league.lovable.app",
  "https://id-preview--f03d0180-c43f-47ba-9b22-a8b83db1125d.lovable.app",
]);

/** Only configured app origins and the intended payment return page are valid. */
export function validatePaymentReturnUrl(
  value: string,
  pathname: "/checkout/return" | "/pro",
  development = false,
): string {
  const invalid = () => new Error("Destino de pagamento inválido.");
  if (typeof value !== "string" || value.length > 2048 || /[\s\\]/.test(value)) {
    throw invalid();
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid();
  }
  const local = development && (url.origin === "http://localhost:8080" || url.origin === "http://127.0.0.1:8080");
  if ((!paymentOrigins.has(url.origin) && !local) || url.username || url.password || url.pathname !== pathname) {
    throw invalid();
  }
  // Keep Stripe's literal {CHECKOUT_SESSION_ID} placeholder intact.
  return value;
}