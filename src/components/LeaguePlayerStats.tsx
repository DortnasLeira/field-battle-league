import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Stats = Database["public"]["Functions"]["league_player_stats"]["Returns"][number];
const metrics = [
  { key: "goals", label: "Gols" },
  { key: "own_goals", label: "Gols contra" },
  { key: "yellows", label: "Amarelos" },
  { key: "reds", label: "Vermelhos" },
] as const;

export function LeaguePlayerStats({ profileId, leagueId }: { profileId?: string; leagueId?: string }) {
  const [result, setResult] = useState<Stats[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void supabase.rpc("league_player_stats", { _profile: profileId, _league: leagueId })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return;
        setResult(data);
        setError(!!error);
      });
    return () => controller.abort();
  }, [profileId, leagueId]);

  const heading = profileId ? "Estatísticas em ligas" : "Ranking de jogadores";
  return <Card role="region" aria-label={heading} className="space-y-3 p-5">
    <h2 className="font-display text-xl">{heading}</h2>
    <p className="text-sm text-muted-foreground">Ocorrências de súmulas validadas.</p>
    {error ? <p role="alert">Falha ao carregar as estatísticas da liga.</p> :
      !result ? <p role="status">Carregando estatísticas…</p> :
      profileId ? <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map(({ key, label }) => <div key={key} className="rounded-md border p-3">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="text-xl font-semibold tabular-nums">{result[0]?.[key] ?? 0}</dd>
        </div>)}
      </dl> : result.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma ocorrência validada nesta classificação.</p> :
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="px-2 py-2">Jogador</th>
              {metrics.map(({ key, label }) => <th key={key} scope="col" className="px-2 py-2">{label}</th>)}
            </tr></thead>
            <tbody>{result.map((row) => <tr key={row.player_id} className="border-b last:border-0">
              <th scope="row" className="px-2 py-2 text-left"><Link to="/jogador/$id" params={{ id: row.player_id }} className="text-primary hover:underline">{row.name}</Link></th>
              {metrics.map(({ key }) => <td key={key} className="px-2 py-2 tabular-nums">{row[key]}</td>)}
            </tr>)}</tbody>
          </table>
        </div>}
  </Card>;
}
