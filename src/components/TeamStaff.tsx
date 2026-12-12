import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Functions = Database["public"]["Functions"];
type Staff = Functions["team_staff"]["Returns"][number];
type Candidate = Functions["search_team_staff"]["Returns"][number];
type RoleChange = Functions["set_team_staff"]["Args"]["_role"];
export const teamRoleLabel = { owner: "Dono", vice: "Vice-dono", admin: "ADM" };

export function TeamStaff({ team, role, onIdentityChanged }: {
  team: { id: string; name: string; city: string | null }; role: Staff["role"];
  onIdentityChanged: (name: string, city: string | null) => void;
}) {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [name, setName] = useState(team.name);
  const [city, setCity] = useState(team.city ?? "");
  const isOwner = role === "owner";

  useEffect(() => {
    const controller = new AbortController();
    void supabase.rpc("team_staff", { _team: team.id }).abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return;
      setStaff(data ?? []);
      setLoadError(!!error);
    });
    return () => controller.abort();
  }, [team.id]);

  async function find() {
    setBusy(true);
    const { data, error } = await supabase.rpc("search_team_staff", { _team: team.id, _name: query.trim() });
    if (error) toast.error(error.message);
    else setCandidates(data);
    setBusy(false);
  }

  async function change(user: string, next: RoleChange) {
    setBusy(true);
    const { error } = await supabase.rpc("set_team_staff", { _team: team.id, _user: user, _role: next });
    if (error) toast.error(error.message);
    else {
      const refreshed = await supabase.rpc("team_staff", { _team: team.id });
      if (refreshed.error) setLoadError(true);
      else { setStaff(refreshed.data); setLoadError(false); }
      toast.success("Gestão atualizada.");
    }
    setBusy(false);
  }

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("update_team_identity", { _team: team.id, _name: name, _city: city });
    if (error) toast.error(error.message);
    else {
      onIdentityChanged(name.trim(), city.trim() || null);
      toast.success("Informações do time atualizadas.");
    }
    setBusy(false);
  }

  const vice = staff.find((entry) => entry.role === "vice");
  const eligible = candidates?.filter((candidate) => !staff.some((member) => member.user_id === candidate.user_id));

  return <Card className="space-y-4 p-5">
    <h2 className="font-display text-xl">Gestão do time</h2>
    <p className="text-sm text-muted-foreground">Seu cargo: {teamRoleLabel[role]}</p>
    {loadError && <p role="alert">Falha ao carregar a gestão. Recarregue a página.</p>}
    <ul className="divide-y">
      {staff.map((entry) => <li key={entry.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div className="min-w-0 break-words"><span className="font-medium">{entry.name}</span> · {teamRoleLabel[entry.role]}</div>
        {isOwner && entry.role !== "owner" && <div className="flex flex-wrap gap-2">
          {entry.role === "vice"
            ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(entry.user_id, "admin")}>Tornar ADM</Button>
            : <Button size="sm" variant="outline" disabled={busy || !!vice} onClick={() => void change(entry.user_id, "vice")}>Tornar vice</Button>}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(entry.user_id, "remove")}>Remover cargo</Button>
        </div>}
      </li>)}
    </ul>
    {role !== "admin" && <form className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="text-sm">Nome do time<Input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={100} required /></label>
      <label className="text-sm">Cidade do time<Input value={city} onChange={(event) => setCity(event.target.value)} maxLength={100} /></label>
      <Button type="submit" disabled={busy || (name === team.name && city === (team.city ?? ""))}>Salvar time</Button>
    </form>}
    {isOwner && <>
      <p className="text-sm text-muted-foreground">O time pode ter um vice e até cinco ADMs. Só o dono atribui e remove cargos.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void find(); }}>
        <label className="text-sm">Buscar conta pelo nome<Input value={query} onChange={(event) => { setQuery(event.target.value); setCandidates(null); }} maxLength={80} /></label>
        <Button type="submit" variant="outline" disabled={busy || query.trim().length < 2}>Buscar conta</Button>
      </form>
      {eligible?.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma conta encontrada para adicionar.</p>}
      {eligible?.map((entry) => <div key={entry.user_id} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
        <span className="mr-auto break-words">{entry.name} · {entry.city || "Cidade não informada"} · {entry.user_id.slice(0, 8)}</span>
        <Button size="sm" disabled={busy || !!vice} onClick={() => void change(entry.user_id, "vice")}>Adicionar como vice</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(entry.user_id, "admin")}>Adicionar como ADM</Button>
      </div>)}
      <Button asChild variant="outline"><Link to="/time/$id/transferir" params={{ id: team.id }}>Transferir gestão</Link></Button>
    </>}
  </Card>;
}
