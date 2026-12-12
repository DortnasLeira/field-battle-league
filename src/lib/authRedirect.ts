export function safeAuthRedirect(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("/") || /[\\\x00-\x20]/.test(value)) return;
  const origin = "https://peladapro.invalid";
  const target = new URL(value, origin);
  if (
    target.origin === origin &&
    !["/auth", "/onboarding", "/reset-password", "/forgot-password"].includes(
      target.pathname.replace(/\/$/, ""),
    )
  ) {
    return target.pathname + target.search + target.hash;
  }
}
