import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bioDraftSchema, bioErrorMessage, type BioEvent } from "./bio";

export const suggestBioFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(bioDraftSchema)
  .handler(async ({ data, context }) => {
    const { data: profile, error } = await context.supabase
      .from("user_profiles")
      .select("type, position, level, founded, field_type, capacity, preferred_field")
      .eq("id", data.profileId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error || !profile) throw new Error("Perfil não encontrado ou acesso não permitido.");

    const { buildBioPrompt } = await import("./bio.server");
    const prompt = buildBioPrompt(profile, data);
    const { streamResponse, GatewayError } = await import("@lovable.dev/ai-gateway");
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: BioEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        let completed = false;
        let refused = false;
        let text = "";
        try {
          const stream = await streamResponse({
            model: "openai/gpt-6-astra",
            ...prompt,
            reasoning: { effort: "low" },
          });
          for await (const event of stream) {
            if (event.type === "response.output_text.delta") {
              text += event.delta;
              send({ type: "delta", text: event.delta });
            } else if (event.type === "response.refusal.delta" || event.type === "response.refusal.done") {
              refused = true;
            } else if (event.type === "response.completed") {
              completed = event.response.status === "completed";
            }
          }
          if (refused) {
            send({ type: "error", message: "A IA não pôde gerar uma bio com esse conteúdo. Sua bio original foi preservada." });
          } else if (!completed || !text.trim()) {
            send({ type: "error", message: bioErrorMessage("incomplete") });
          } else {
            send({ type: "done" });
          }
        } catch (err) {
          if (err instanceof GatewayError) {
            console.error("Bio AI failed", { code: err.code, status: err.httpStatus, outcome: err.outcome, recovery: err.recovery, remote: err.remote, ids: err.ids });
            send({ type: "error", message: bioErrorMessage(err.code) });
          } else {
            console.error("Bio AI application failure");
            send({ type: "error", message: bioErrorMessage("application_error") });
          }
        } finally {
          controller.close();
        }
      },
    });
    return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
  });