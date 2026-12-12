import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";

export function TeamRoster({ teamId }: { teamId: string }) {
  const [players, setPlayers] = useState<{ id: string; name: string; position: string | null }[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void supabase.from("team_roster").select("user_profiles(id,name,position)")
      .eq("team_id", teamId).order("joined_at").abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return;
        setError(!!error);
        setPlayers(data?.flatMap(({ user_profiles }) => user_profiles ? [user_profiles] : []) ?? null);
      });
    return () => controller.abort();
  }, [teamId]);
  return <Card role="region" aria-label="Elenco" className="space-y-3 p-5">
    <h2 className="font-display text-xl">Elenco {players && <span className="text-muted-foreground">({players.length})</span>}</h2>
    {error ? <p role="alert">Falha ao carregar o elenco.</p> :
      !players ? <p role="status">Carregando elenco…</p> :
      players.length === 0 ? <p className="text-sm text-muted-foreground">O time ainda não tem jogadores no elenco.</p> :
      <ul className="grid gap-2 sm:grid-cols-2">
        {players.map((player) => <li key={player.id} className="min-w-0 rounded-md border p-3">
          <Link className="break-words font-medium text-primary hover:underline" to="/jogador/$id" params={{ id: player.id }}>{player.name}</Link>
          {player.position && <p className="text-sm text-muted-foreground">{player.position}</p>}
        </li>)}
      </ul>}
  </Card>;
}
