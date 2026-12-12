import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import { computeStandings } from "@/lib/store";
import { LeaguePlayerStats } from "@/components/LeaguePlayerStats";

export const Route = createFileRoute("/ligas")({
  validateSearch: (search: Record<string, unknown>): { liga?: string } => ({
    liga: typeof search.liga === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(search.liga) ? search.liga : undefined,
  }),
  head: () => ({ meta: [{ title: "Ligas — PeladaPro" }] }),
  component: LigasPage,
});

type League = Tables<"league_competitions">;
type Team = Pick<Tables<"teams">, "id" | "name">;
type Entry = Pick<Tables<"league_entries">, "team_id" | "status"> & { teams: { name: string } | null };
type Fixture = Pick<Tables<"matches">, "id" | "league_round" | "home_team_id" | "away_team_id" | "status"
  | "home_score" | "away_score" | "scheduled_at" | "location" | "league_confirmed_location">;
type Operation = () => PromiseLike<{ error: { message: string } | null }>;
type Run = (operation: Operation, message: string) => Promise<boolean>;

const zone = "America/Sao_Paulo";
const localDay = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short" });
const localTime = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" });
const matchDate = new Intl.DateTimeFormat("pt-BR", { timeZone: zone, dateStyle: "short", timeStyle: "short" });
const entryStatus = { pending: "Pendente", approved: "Aprovada", rejected: "Recusada" };

function LigasPage() {
  const { session, profiles, loading } = useAuth();
  if (loading) return <p role="status">Carregando ligas…</p>;
  if (!session) return <Card className="space-y-3 p-5">
    <h1 className="font-display text-3xl">Ligas</h1>
    <p>Entre para acompanhar ligas e inscrever seu time.</p>
    <Button asChild><Link to="/auth" search={{ redirect: "/ligas" }}>Entrar</Link></Button>
  </Card>;
  return <LeagueDirectory key={session.user.id} userId={session.user.id} hasFieldProfile={profiles.some((p) => p.type === "field")} />;
}

function LeagueDirectory({ userId, hasFieldProfile }: { userId: string; hasFieldProfile: boolean }) {
  const { liga } = Route.useSearch();
  const navigate = useNavigate({ from: "/ligas" });
  const [leagues, setLeagues] = useState<League[] | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const [directory, staff] = await Promise.all([
      supabase.from("league_competitions").select("*").order("created_at", { ascending: false }),
      supabase.from("team_members").select("teams(id,name)").eq("user_id", userId),
    ]);
    setFailed(!!directory.error || !!staff.error);
    if (directory.data) setLeagues(directory.data);
    if (staff.data) setTeams(staff.data.flatMap((entry) => entry.teams ? [entry.teams] : []));
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  const current = liga ? leagues?.find((league) => league.id === liga) : leagues?.[0];

  async function select(id: string) {
    await navigate({ to: "/ligas", search: { liga: id } });
  }

  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="font-display text-3xl">Ligas</h1><p className="text-muted-foreground">Inscrições, tabela de jogos e classificação.</p></div>
      {(hasFieldProfile || teams.length > 0) && <CreateLeague onCreated={async (id) => { await load(); await select(id); }} />}
    </header>
    {failed && <p role="alert">Falha ao carregar as ligas ou seus times. <Button size="sm" variant="outline" onClick={() => void load()}>Tentar novamente</Button></p>}
    {!leagues && !failed && <p role="status">Carregando ligas…</p>}
    {leagues?.length === 0 && <Card className="p-5 text-muted-foreground">Nenhuma liga cadastrada.</Card>}
    {!!leagues?.length && <label className="block max-w-lg text-sm">Liga
      <select className="mt-1 block w-full rounded-md border bg-background p-2" value={current?.id ?? ""} onChange={(e) => void select(e.target.value)}>
        {!current && <option value="" disabled>Selecione uma liga</option>}
        {leagues.map((league) => <option key={league.id} value={league.id}>{league.name} · {league.season}</option>)}
      </select>
    </label>}
    {liga && leagues && !current && <p>Liga indisponível.</p>}
    {current && <LeagueDetails key={current.id} league={current} teams={teams} organizer={current.organizer_user_id === userId} refreshLeague={load} />}
  </div>;
}

function CreateLeague({ onCreated }: { onCreated: (id: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("create_league", {
        _name: String(form.get("name")), _region: String(form.get("region")),
        _season: String(form.get("season")), _starts_on: String(form.get("starts")),
      });
      if (error) toast.error(error.message);
      else {
        await onCreated(data);
        setOpen(false);
        toast.success("Liga criada. As inscrições estão abertas.");
      }
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button><Plus className="mr-2 h-4 w-4" /> Criar nova liga</Button></DialogTrigger>
    <DialogContent>
      <DialogHeader><DialogTitle>Criar nova liga</DialogTitle><DialogDescription>Cadastre a temporada para receber inscrições de times.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => void create(e)}>
        <label className="block text-sm">Nome da liga<Input name="name" required minLength={2} maxLength={100} /></label>
        <label className="block text-sm">Região<Input name="region" required minLength={2} maxLength={100} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">Temporada<Input name="season" required maxLength={24} defaultValue={localDay.format(new Date()).slice(0, 4)} /></label>
          <label className="block text-sm">Data de início<Input name="starts" type="date" required defaultValue={localDay.format(new Date())} /></label>
        </div>
        <Button type="submit" disabled={busy}>Criar liga</Button>
      </form>
    </DialogContent>
  </Dialog>;
}

function LeagueDetails({ league, teams, organizer, refreshLeague }: {
  league: League; teams: Team[]; organizer: boolean; refreshLeague: () => Promise<void>;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState("");
  const id = league.id;
  const load = useCallback(async (signal?: AbortSignal) => {
    const registration = supabase.from("league_entries").select("team_id,status,teams(name)").eq("league_id", id).order("submitted_at");
    const matches = supabase.from("matches")
      .select("id,league_round,home_team_id,away_team_id,status,home_score,away_score,scheduled_at,location,league_confirmed_location")
      .eq("league_competition_id", id).order("league_round").order("scheduled_at").order("id");
    const [entryResult, fixturesResult] = await Promise.all(
      signal ? [registration.abortSignal(signal), matches.abortSignal(signal)] : [registration, matches],
    );
    if (signal?.aborted) return;
    setFailed(!!entryResult.error || !!fixturesResult.error);
    setLoaded(true);
    if (entryResult.data) setEntries(entryResult.data);
    if (fixturesResult.data) setFixtures(fixturesResult.data);
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const run: Run = async (operation, message) => {
    setWorking(true);
    try {
      const { error } = await operation();
      if (error) { toast.error(error.message); return false; }
      await load();
      toast.success(message);
      return true;
    } finally {
      setWorking(false);
    }
  };

  const pending = entries.filter((entry) => entry.status === "pending");
  const approved = entries.filter((entry) => entry.status === "approved")
    .sort((a, b) => (a.teams?.name ?? "").localeCompare(b.teams?.name ?? "", "pt-BR"));
  const teamNames = new Map(entries.map((entry) => [entry.team_id, entry.teams?.name ?? "Time"]));
  const ownEntries = entries.filter((entry) => teams.some((team) => team.id === entry.team_id));
  const eligibleTeams = teams.filter((team) => !ownEntries.some((entry) => entry.team_id === team.id));
  const teamId = eligibleTeams.some((team) => team.id === selectedTeam) ? selectedTeam : eligibleTeams[0]?.id ?? "";
  const standings = computeStandings(id, fixtures.flatMap((match) => match.home_team_id && match.away_team_id ? [{
    leagueId: id, homeId: match.home_team_id, awayId: match.away_team_id,
    homeScore: match.home_score ?? undefined, awayScore: match.away_score ?? undefined, status: match.status,
  }] : []), approved.map((entry) => entry.team_id));
  const rounds = Array.from(new Set(fixtures.map((match) => match.league_round)));

  return <div className="space-y-5">
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="font-display text-2xl">{league.name}</h2>
          <p className="text-sm text-muted-foreground">{league.region} · Temporada {league.season} · Início em {league.starts_on.split("-").reverse().join("/")}</p></div>
        <Badge variant="outline">{league.fixtures_generated_at ? "Inscrições encerradas" : "Inscrições abertas"}</Badge>
      </div>
      {failed && <p role="alert">Falha ao carregar inscrições ou jogos. <Button size="sm" variant="outline" onClick={() => void load()}>Tentar novamente</Button></p>}
      {!loaded && <p role="status">Carregando tabela…</p>}
      {ownEntries.length > 0 && <ul aria-label="Inscrições dos meus times" className="space-y-1">
        {ownEntries.map((entry) => <li className="flex flex-wrap items-center gap-2" key={entry.team_id}>{teamNames.get(entry.team_id)} <Badge variant="outline">{entryStatus[entry.status]}</Badge></li>)}
      </ul>}
      {loaded && !failed && !league.fixtures_generated_at && teamId && <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        void run(() => supabase.rpc("enter_league", { _league: id, _team: teamId }), "Inscrição enviada para avaliação.");
      }}>
        <label className="text-sm">Time a inscrever
          <select className="mt-1 block w-full rounded-md border bg-background p-2" value={teamId} onChange={(event) => setSelectedTeam(event.target.value)}>
            {eligibleTeams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}
          </select>
        </label>
        <Button disabled={working}>Inscrever time</Button>
      </form>}
    </Card>

    {organizer && loaded && !failed && <Card role="region" aria-label="Inscrições da liga" className="space-y-3 p-5">
      <h3 className="font-display text-xl">Inscrições da liga</h3>
      {entries.length === 0 && <p className="text-sm text-muted-foreground">Nenhum time enviou inscrição.</p>}
      {entries.map((entry) => <div key={entry.team_id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
        <div><p className="font-medium">{teamNames.get(entry.team_id)}</p><p className="text-sm text-muted-foreground">{entryStatus[entry.status]}</p></div>
        {entry.status === "pending" && <div className="flex gap-2">
          <Button size="sm" disabled={working} onClick={() => void run(() => supabase.rpc("decide_league_entry", { _league: id, _team: entry.team_id, _approve: true }), "Inscrição aprovada.")}>Aprovar</Button>
          <Button size="sm" variant="outline" disabled={working} onClick={() => void run(() => supabase.rpc("decide_league_entry", { _league: id, _team: entry.team_id, _approve: false }), "Inscrição recusada.")}>Recusar</Button>
        </div>}
      </div>)}
      {!league.fixtures_generated_at && <div className="space-y-2 pt-2">
        <p className="text-sm text-muted-foreground">Avalie todas as inscrições e aprove pelo menos dois times. Gerar a tabela encerra as inscrições.</p>
        <Button disabled={working || approved.length < 2 || pending.length > 0} onClick={() => void run(async () => {
          const result = await supabase.rpc("generate_league_fixtures", { _league: id });
          if (!result.error) await refreshLeague();
          return result;
        }, "Tabela de jogos gerada.")}>Gerar tabela de jogos</Button>
      </div>}
    </Card>}

    <Card role="region" aria-label="Classificação" className="space-y-2 p-5">
      <h3 className="font-display text-xl">Classificação</h3>
      {loaded && standings.length === 0 && <p className="text-sm text-muted-foreground">Nenhum time aprovado.</p>}
      {!!standings.length && <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-muted-foreground">
            {["Pos.", "Time", "Pts", "J", "V", "E", "D", "GP", "GC", "SG"].map((label) => <th key={label} scope="col" className="px-2 py-2">{label}</th>)}
          </tr></thead>
          <tbody>{standings.map((row, index) => <tr key={row.teamId} className="border-b last:border-0">
            <td className="px-2 py-2">{index + 1}</td>
            <th scope="row" className="min-w-28 px-2 py-2 text-left">
              <Link to="/time/$id" params={{ id: row.teamId }} className="hover:underline">{teamNames.get(row.teamId)}</Link></th>
            {[row.points, row.played, row.wins, row.draws, row.losses, row.goalsFor, row.goalsAgainst, row.goalDiff]
              .map((value, field) => <td key={field} className="px-2 py-2 tabular-nums">{value}</td>)}
          </tr>)}</tbody>
        </table>
      </div>}
      <p className="text-xs text-muted-foreground">Vitória vale 3 pontos, empate vale 1. Desempates por vitórias, saldo e gols pró.</p>
    </Card>

    <LeaguePlayerStats key={id} leagueId={id} />
    <Card role="region" aria-label="Tabela de jogos" className="space-y-4 p-5">
      <h3 className="font-display text-xl">Tabela de jogos</h3>
      {loaded && fixtures.length === 0 && <p className="text-sm text-muted-foreground">A tabela ainda não foi gerada.</p>}
      {rounds.map((round) => <section key={round} className="space-y-2">
        <h4 className="font-semibold">Rodada {round}</h4>
        {fixtures.filter((match) => match.league_round === round).map((match) => <LeagueMatch key={match.id} match={match}
          home={teamNames.get(match.home_team_id ?? "") ?? "Mandante"} away={teamNames.get(match.away_team_id ?? "") ?? "Visitante"}
          league={league} organizer={organizer} working={working} run={run}
          canOpen={organizer || teams.some((team) => team.id === match.home_team_id || team.id === match.away_team_id)} />)}
      </section>)}
    </Card>
  </div>;
}

function LeagueMatch({ match, home, away, league, organizer, working, run, canOpen }: {
  match: Fixture; home: string; away: string; league: League; organizer: boolean; working: boolean; run: Run; canOpen: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const finished = match.status === "completed";
  const time = match.scheduled_at ? new Date(match.scheduled_at) : null;
  const location = match.league_confirmed_location ?? match.location;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const ok = await run(() => supabase.rpc("schedule_league_match", {
      _league: league.id, _match: match.id, _kickoff: String(data.get("kickoff")), _location: String(data.get("location")),
    }), "Horário e local salvos.");
    if (ok) setEditing(false);
  }

  return <div className="space-y-3 rounded-md border p-3" role="group" aria-label={home + " × " + away}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="font-semibold">{home} × {away}</p>
        <p className="text-sm text-muted-foreground">{time ? matchDate.format(time) : "Horário a definir"}{location ? " · " + location : ""}</p></div>
      {finished && <Badge aria-label="Placar">{match.home_score} × {match.away_score}</Badge>}
    </div>
    {!editing && canOpen && <div className="flex flex-wrap gap-2">
      {canOpen && <Button size="sm" variant="outline" asChild><Link to="/partida/$id" params={{ id: match.id }}>Abrir partida</Link></Button>}
      <Button size="sm" variant="outline" asChild><Link to="/sumula/$matchId" params={{ matchId: match.id }}>Abrir súmula</Link></Button>
      {organizer && !finished && !match.league_confirmed_location && <Button size="sm" variant="outline" disabled={working} onClick={() => setEditing(true)}>{time ? "Editar horário e local" : "Agendar jogo"}</Button>}
    </div>}
    {organizer && editing && <form className="grid gap-2 sm:flex sm:flex-wrap sm:items-end" onSubmit={(e) => void submit(e)}>
        <label className="text-sm">Data e horário<Input type="datetime-local" name="kickoff" required
          min={league.starts_on + "T00:00"} defaultValue={time ? localTime.format(time).replace(" ", "T") : ""} /></label>
        <label className="text-sm">Local do jogo<Input name="location" placeholder="Opcional antes da reserva" minLength={2} maxLength={160} defaultValue={match.location ?? ""} /></label>
      <div className="flex gap-2">
        <Button type="submit" disabled={working}>Salvar horário</Button>
        <Button type="button" variant="outline" disabled={working} onClick={() => setEditing(false)}>Cancelar</Button>
      </div>
    </form>}
  </div>;
}
