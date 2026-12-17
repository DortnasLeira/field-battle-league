import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

type Player = Pick<Tables<"user_profiles">, "id" | "name" | "city" | "position">;
type Invitation = Pick<Tables<"team_invitations">, "id" | "team_id" | "player_user_id" | "status"> & {
  teams: { name: string } | null;
  player_profile_id: string;
};
const labels = { pending: "Pendente", accepted: "Aceito", declined: "Recusado", closed: "Encerrado" };

export function TeamInvitations({ userId, managedTeams, preselected }: {
  userId: string; managedTeams: { id: string; name: string }[]; preselected?: string;
}) {
  const [rows, setRows] = useState<Invitation[] | null>(null);
  const [playerNames, setPlayerNames] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const [team, setTeam] = useState("");
  const [query, setQuery] = useState("");
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [selected, setSelected] = useState<Player | null>(null);
  const teamId = managedTeams.some((item) => item.id === team) ? team : managedTeams[0]?.id ?? "";
  const canInvite = !!teamId;

  const load = useCallback(async (signal?: AbortSignal) => {
    const request = supabase.from("team_invitations").select("id,team_id,player_user_id,player_profile_id,status,teams(name)")
      .order("created_at", { ascending: false });
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (signal?.aborted) return;
    setFailed(!!error);
    if (data) {
      setRows(data);
      const ids = [...new Set(data.filter((row) => row.player_user_id !== userId).map((row) => row.player_profile_id))];
      if (!ids.length) { setPlayerNames({}); return; }
      const names = supabase.rpc("directory_profiles", { _type: "player" }).select("id,name").in("id", ids);
      const { data: profiles, error: nameError } = await (signal ? names.abortSignal(signal) : names);
      if (signal?.aborted) return;
      setPlayerNames(Object.fromEntries((profiles ?? []).map(({ id, name }) => [id, name])));
      if (nameError) setFailed(true);
    }
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!preselected || !canInvite) return;
    const controller = new AbortController();
    void supabase.rpc("directory_profiles", { _id: preselected, _type: "player" })
      .select("id,name,city,position").eq("is_owner", false).abortSignal(controller.signal).maybeSingle().then(({ data, error }) => {
        if (!controller.signal.aborted && !error) setSelected(data);
      });
    return () => controller.abort();
  }, [preselected, canInvite, userId]);

  async function search() {
    setWorking(true);
    const name = query.trim().replace(/[\\%_]/g, (letter) => "\\" + letter);
    const { data, error } = await supabase.rpc("directory_profiles", { _type: "player" }).select("id,name,city,position")
      .eq("is_owner", false).ilike("name", "%" + name + "%").order("name").limit(15);
    if (error) toast.error(error.message);
    else setPlayers(data);
    setWorking(false);
  }

  async function send() {
    if (!selected || !teamId) return;
    setWorking(true);
    const { error } = await supabase.rpc("invite_team_player", { _team: teamId, _profile: selected.id });
    if (error) toast.error(error.message);
    else {
      toast.success("Convite enviado.");
      setSelected(null);
      setPlayers(null);
      setQuery("");
      await load();
    }
    setWorking(false);
  }

  async function respond(invitation: string, accept: boolean) {
    setWorking(true);
    const { error } = await supabase.rpc("respond_team_invitation", { _id: invitation, _accept: accept });
    if (error) toast.error(error.message);
    else toast.success(accept ? "Convite aceito. Você entrou no elenco." : "Convite recusado.");
    await load();
    setWorking(false);
  }

  const received = rows?.filter((row) => row.player_user_id === userId);
  const sent = rows?.filter((row) => row.player_user_id !== userId);
  return <div className="space-y-5">
    {failed && <div role="alert" className="flex items-center gap-2">
      Falha ao carregar convites. <Button size="sm" variant="outline" onClick={() => void load()}>Tentar novamente</Button>
    </div>}
    {!!managedTeams.length && <Card className="space-y-4 p-5">
      <h2 className="font-display text-xl">Convidar jogador</h2>
      <label className="block max-w-sm text-sm">Time
        <select className="mt-1 block w-full rounded-md border bg-background p-2" value={teamId}
          onChange={(event) => setTeam(event.target.value)} disabled={working}>
          {managedTeams.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <label className="text-sm">Nome do jogador<Input value={query} maxLength={80}
          onChange={(event) => { setQuery(event.target.value); setPlayers(null); setSelected(null); }} /></label>
        <Button type="submit" variant="outline" disabled={working || query.trim().length < 2}>Buscar jogadores</Button>
      </form>
      {players?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum jogador encontrado.</p>}
      {players?.map((player) => <div key={player.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
        <div><Link to="/jogador/$id" params={{ id: player.id }} className="font-medium">{player.name}</Link>
          <p className="text-sm text-muted-foreground">{[player.position, player.city].filter(Boolean).join(" · ")}</p></div>
        <Button variant="outline" size="sm" disabled={working} onClick={() => setSelected(player)}>Selecionar {player.name}</Button>
      </div>)}
      {selected && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
        <span>Convite para <strong>{selected.name}</strong></span>
        <Button disabled={working} onClick={() => void send()}>Enviar convite</Button>
      </div>}
    </Card>}
    <section aria-label="Convites recebidos" className="space-y-2">
      <h2 className="font-display text-lg">Convites recebidos</h2>
      {!rows && !failed && <p role="status">Carregando convites…</p>}
      {received?.length === 0 && <p className="text-sm text-muted-foreground">Você ainda não recebeu convites.</p>}
      {received?.map((row) => <Card key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div><Link to="/time/$id" params={{ id: row.team_id }} className="font-medium">{row.teams?.name ?? "Time"}</Link>
          <p className="text-sm text-muted-foreground">{labels[row.status]}</p></div>
        {row.status === "pending" && <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={working} onClick={() => void respond(row.id, true)}>Aceitar convite</Button>
          <Button size="sm" variant="outline" disabled={working} onClick={() => void respond(row.id, false)}>Recusar convite</Button>
        </div>}
      </Card>)}
    </section>
    {!!managedTeams.length && <section aria-label="Convites enviados" className="space-y-2">
      <h2 className="font-display text-lg">Convites enviados</h2>
      {sent?.length === 0 && <p className="text-sm text-muted-foreground">Seu time ainda não enviou convites.</p>}
      {sent?.map((row) => <Card key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
        <span>{playerNames[row.player_profile_id] ?? "Jogador"} · {row.teams?.name ?? "Time"}</span><span>{labels[row.status]}</span>
      </Card>)}
    </section>}
  </div>;
}
