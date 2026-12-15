import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import type { Database } from "@/integrations/supabase/types";
import { PublicPlayerDashboard } from "@/components/PublicPlayerDashboard";

export const Route = createFileRoute("/jogador/$id")({
  head: () => ({ meta: [{ title: "Perfil do Jogador — PeladaPro" }] }),
  component: PlayerPublicPage,
});

function PlayerPublicPage() {
  const { id } = Route.useParams();
  const { session, loading } = useAuth();
  const [player, setPlayer] = useState<Database["public"]["Functions"]["directory_profiles"]["Returns"][number] | null>(null);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (loading) return;
    supabase
      .rpc("directory_profiles", { _id: id, _type: "player" })
      .maybeSingle()
      .then(({ data }) => {
        setPlayer(data ?? null);
        setFetching(false);
      });
  }, [id, loading]);

  if (fetching) return <p className="text-sm text-muted-foreground">Carregando...</p>;
  if (!player) return <p data-testid="not-found" className="text-sm text-muted-foreground">Jogador não encontrado.</p>;

  return (
    <div className="space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/buscar"><ArrowLeft className="mr-1 h-4 w-4" /> Voltar para a busca</Link>
      </Button>
      <PublicPlayerDashboard profile={player} isVisitor={!session} />
    </div>
  );
}
