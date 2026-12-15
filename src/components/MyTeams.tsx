import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { teamRoleLabel } from "@/components/TeamStaff";
import { supabase } from "@/integrations/supabase/client";

export function MyTeams({ userId, showEmpty }: { userId: string; showEmpty: boolean }) {
  const [links, setLinks] = useState<{ id: string; name: string; role: string }[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      supabase.from("team_members").select("role,is_vice,teams(id,name)").eq("user_id", userId).abortSignal(controller.signal),
      supabase.from("team_roster").select("teams(id,name)").eq("player_user_id", userId).abortSignal(controller.signal),
    ]).then(([staff, roster]) => {
      if (controller.signal.aborted) return;
      setFailed(!!staff.error || !!roster.error);
      const teams = new Map<string, { id: string; name: string; role: string }>();
      roster.data?.forEach(({ teams: team }) => { if (team) teams.set(team.id, { ...team, role: "Jogador" }); });
      staff.data?.forEach(({ teams: team, role, is_vice }) => {
        if (team) teams.set(team.id, { ...team, role: is_vice ? "Vice-dono" : teamRoleLabel[role] });
      });
      setLinks(Array.from(teams.values()));
    });
    return () => controller.abort();
  }, [userId]);
  if (!showEmpty && !links?.length && !failed) return null;
  return <Card className="space-y-3 p-5">
    <h2 className="font-display text-xl">Meus times</h2>
    {failed ? <p role="alert">Falha ao carregar os times.</p> :
      links === null ? <p>Carregando times…</p> :
      links.length === 0 ? <div className="space-y-3">
        <p className="text-muted-foreground">Sua conta ainda não está no elenco ou na gestão de um time.</p>
        <Button asChild variant="outline"><Link to="/buscar">Buscar times</Link></Button>
      </div> :
      <div className="flex flex-wrap gap-2">
        {links.map((team) => <Button asChild key={team.id} variant="outline" className="h-auto whitespace-normal text-left">
          <Link to="/time/$id" params={{ id: team.id }}>{team.name} · {team.role}</Link>
        </Button>)}
      </div>}
  </Card>;
}
