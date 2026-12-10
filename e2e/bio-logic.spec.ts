import { test, expect } from "@playwright/test";
import { bioDraftSchema, bioErrorMessage } from "../src/lib/bio";
import { buildBioPrompt } from "../src/lib/bio.server";
import { parsePricingRules, computeSlotPrice } from "../src/lib/pricing";

const draft = { profileId: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", name: "Teste Pelada", city: "São Paulo/SP", bio: "" };
for (const [type, persona] of [["player", "jogador de futebol amador"], ["team", "time de futebol amador"], ["field", "estabelecimento ou complexo esportivo"], ["referee", "árbitro independente de futebol amador"]]) {
  test(`Bio: contexto correto para ${type}`, () => {
    const prompt = buildBioPrompt({ type, position: null, level: null, founded: null, field_type: null, capacity: null, preferred_field: null }, draft);
    expect(JSON.parse(prompt.input).persona).toBe(persona);
    expect(JSON.parse(prompt.input).name).toBe("Teste Pelada");
    expect(JSON.parse(prompt.input).existingBio).toBe("");
  });
}
test("Bio: rejeita nome vazio antes de gerar", () => {
  expect(bioDraftSchema.safeParse({ ...draft, name: " " }).success).toBe(false);
});
test("Bio: dados nulos não viram fatos inventados", () => {
  const prompt = buildBioPrompt({ type: "referee", position: null, level: null, founded: null, field_type: null, capacity: null, preferred_field: null }, draft);
  expect(JSON.parse(prompt.input).facts).toEqual({});
});
test("Bio: crédito indisponível preserva o texto", () => {
  expect(bioErrorMessage("payment_required")).toContain("Sua bio foi preservada");
});
test("Preço: regra de 30% mantém valor de 130 sobre base 100", () => {
  const rules = parsePricingRules([{ id: "peak", name: "Nobre", days: ["mon"], start: "18:00", end: "23:00", mode: "percent", value: 30 }]);
  expect(computeSlotPrice(100, rules, "2026-12-07T19:00:00").price).toBe(130);
});
test("Preço: rejeita regras inválidas em vez de ignorar cobrança", () => {
  expect(() => parsePricingRules({ invalid: true })).toThrow();
});