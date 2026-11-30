import { z } from "zod";

export const bioDraftSchema = z.object({
  profileId: z.string().uuid(),
  name: z.string().trim().min(1, "Informe o nome antes de gerar a bio.").max(200),
  city: z.string().trim().max(200),
  bio: z.string().max(5000, "A bio deve ter no máximo 5.000 caracteres para usar a IA."),
});

export type BioDraft = z.infer<typeof bioDraftSchema>;
export const bioEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type BioEvent = z.infer<typeof bioEventSchema>;

export function bioErrorMessage(code: string): string {
  if (code === "payment_required") return "A geração está sem créditos de IA. Adicione créditos para continuar. Sua bio foi preservada.";
  if (code === "rate_limited") return "A IA está recebendo muitos pedidos. Aguarde antes de tentar novamente. Sua bio foi preservada.";
  if (code === "permission_denied") return "O acesso ao modelo OpenAI não está autorizado. Sua bio foi preservada.";
  if (code === "authentication_error" || code === "configuration_error") return "A IA não está disponível no momento. Sua bio foi preservada.";
  return "Não foi possível concluir a sugestão. Sua bio foi preservada; nenhuma nova tentativa será feita automaticamente.";
}