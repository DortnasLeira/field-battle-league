import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const TransferSchema = z.object({
  teamId: z.string().uuid(),
  newOwnerUserId: z.string().uuid(),
});

export const transferTeamOwnershipFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => TransferSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("transfer_team_ownership", {
      _team: data.teamId, _user: data.newOwnerUserId,
    });
    if (error) throw new Error(error.message);
    return { ok: true as const, teamId: data.teamId, newOwnerUserId: data.newOwnerUserId };
  });
