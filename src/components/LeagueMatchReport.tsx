import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useProtectedAccess } from "@/lib/useProtectedAccess";

type Report = Database["public"]["Functions"]["league_report_details"]["Returns"][number];
type RosterPlayer = { team_id: string; player_id: string; player_name: string };
type ReportEvent = { team_id: string; player_id: string; kind: keyof typeof eventTypes; minute: number; player_name?: string };
const eventTypes = { goal: "Gol", own_goal: "Gol contra", yellow: "Cartão amarelo", red: "Cartão vermelho" };
const calendar = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long", timeStyle: "short", timeZone: "America/Sao_Paulo",
});
const states = {
  waiting: "Aguardando envio do árbitro",
  pending: "Aguardando validação",
  returned: "Devolvida para correção",
  validated: "Súmula validada",
  legacy: "Resultado oficial anterior à súmula",
};

export function LeagueMatchReport({ matchId }: { matchId: string }) {
  const { status, session } = useProtectedAccess("auth", { redirectBack: "/sumula/" + matchId });
  if (status === "loading" || !session) return <RouteLoadingSkeleton label="Carregando súmula" />;
  return <ReportDetails key={matchId + session.user.id} matchId={matchId} />;
}

function ReportDetails({ matchId }: { matchId: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const [returning, setReturning] = useState(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    const query = supabase.rpc("league_report_details", { _match: matchId });
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (signal?.aborted) return;
    setReport(data?.[0] ?? null);
    setFailed(!!error);
    setLoaded(true);
  }, [matchId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function run(operation: PromiseLike<{ error: { message: string } | null }>, message: string) {
    setWorking(true);
    try {
      const { error } = await operation;
      if (error) toast.error(error.message);
      else {
        toast.success(message);
        setReturning(false);
      }
      await load();
    } finally {
      setWorking(false);
    }
  }

  if (!loaded) return <RouteLoadingSkeleton label="Carregando súmula" />;
  if (!report) return <Card className="space-y-3 p-5">
    <h1 className="font-display text-xl">{failed ? "Falha ao carregar a súmula" : "Súmula indisponível para esta conta"}</h1>
    {failed && <Button variant="outline" onClick={() => void load()}>Tentar novamente</Button>}
  </Card>;

  const { revision, report_status } = report;
  const isOfficial = report_status === "validated" || report_status === "legacy";

  function submit(home: number, away: number, notes: string, events: ReportEvent[]) {
    void run(supabase.rpc("submit_league_report", {
      _match: matchId, _home: home, _away: away, _notes: notes, _events: events,
    }), "Súmula enviada para validação.");
  }

  function review(approve: boolean, reason = "") {
    if (!revision) return;
    void run(supabase.rpc("review_league_report", {
      _match: matchId, _revision: revision, _approve: approve, _reason: reason,
    }), approve ? "Súmula validada e classificação atualizada." : "Súmula devolvida ao árbitro.");
  }

  return <div className="space-y-4">
    <Button asChild size="sm" variant="ghost"><Link to="/partida/$id" params={{ id: matchId }}>Voltar à partida</Link></Button>
    <header>
      <p className="text-sm text-primary">{report.league_name} · Rodada {report.league_round}</p>
      <h1 className="font-display text-3xl">Súmula da partida</h1>
      <p className="break-words font-medium">{report.home_name} × {report.away_name}</p>
      <p className="text-sm text-muted-foreground">
        {report.scheduled_at ? calendar.format(new Date(report.scheduled_at)) : "Horário a definir"}
        {report.location && " · " + report.location}
      </p>
    </header>
    <Card className="space-y-3 p-5">
      <p role="status" className="font-semibold">{states[report_status]}</p>
      {report.referee_name && <p className="text-sm">Árbitro: {report.referee_name}</p>}
      {report_status === "waiting" && <p className="text-sm text-muted-foreground">
        {report.available_at
          ? "O árbitro confirmado pode enviar o placar após " + calendar.format(new Date(report.available_at)) + "."
          : "A partida precisa de campo e arbitragem confirmados para liberar a súmula."}
      </p>}
      {report.home_score !== null && report.away_score !== null && <div>
        <p className="text-sm text-muted-foreground">{isOfficial ? "Placar oficial" : "Placar informado pelo árbitro"}</p>
        <p aria-label={isOfficial ? "Placar oficial" : "Placar informado pelo árbitro"} className="text-2xl font-bold">
          {report.home_score} × {report.away_score}
        </p>
      </div>}
      {report.notes && !report.can_submit && <p className="whitespace-pre-wrap break-words text-sm">{report.notes}</p>}
      {report.review_note && <p className="whitespace-pre-wrap break-words text-sm">Motivo da devolução: {report.review_note}</p>}
      {report_status === "pending" && <p className="text-sm text-muted-foreground">A classificação será atualizada após a validação do organizador.</p>}
      {isOfficial && <Button asChild variant="outline"><Link to="/ligas" search={{ liga: report.league_id }}>Ver classificação</Link></Button>}
    </Card>

    {report.can_submit
      ? <ReportSubmission key={revision ?? "initial"} report={report} working={working} onSubmit={submit} />
      : (report.can_review || isOfficial || report_status === "pending" || report_status === "returned") &&
        <ReportEvents report={report} />}
    {report.can_review && <Card className="space-y-3 p-5">
      <h2 className="font-display text-lg">Revisar súmula</h2>
      {returning ? <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        review(false, String(new FormData(event.currentTarget).get("reason")));
      }}>
        <label className="block text-sm">Motivo da devolução<Textarea name="reason" required maxLength={500} /></label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={working}>Enviar devolução</Button>
          <Button type="button" variant="outline" disabled={working} onClick={() => setReturning(false)}>Cancelar</Button>
        </div>
      </form> : <div className="flex flex-wrap gap-2">
        <Button disabled={working} onClick={() => review(true)}>Validar súmula</Button>
        <Button variant="outline" disabled={working} onClick={() => setReturning(true)}>Devolver para correção</Button>
      </div>}
    </Card>}
  </div>;
}

function ReportEvents({ report }: { report: Report }) {
  const events = report.events as ReportEvent[];
  return <Card role="region" aria-label="Gols e cartões" className="space-y-3 p-5">
    <h2 className="font-display text-lg">Gols e cartões</h2>
    {events.length ? <ul className="divide-y">{events.map((event, index) =>
      <li key={index} className="break-words py-2 text-sm">
        <span className="font-semibold">{event.minute}′ · {eventTypes[event.kind]}</span>
        {" · " + event.player_name + " · " + (event.team_id === report.home_id ? report.home_name : report.away_name)}
      </li>)}</ul> :
      <p className="text-sm text-muted-foreground">
        {report.home_score === null && (report.report_status === "pending" || report.report_status === "returned")
          ? "As ocorrências ficam disponíveis após a validação."
          : "Nenhum gol ou cartão registrado por jogador."}
      </p>}
  </Card>;
}

function ReportSubmission({ report, working, onSubmit }: {
  report: Report; working: boolean; onSubmit: (home: number, away: number, notes: string, events: ReportEvent[]) => void;
}) {
  const roster = report.roster as RosterPlayer[];
  const [events, setEvents] = useState<ReportEvent[]>(report.events as ReportEvent[]);
  const teams = [{ id: report.home_id, name: report.home_name }, { id: report.away_id, name: report.away_name }];
  const selectClass = "mt-1 block h-9 w-full min-w-0 rounded-md border border-input bg-background px-2";

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const home = Number(form.get("home"));
    const away = Number(form.get("away"));
    const goals = (team: string) => events.filter((e) =>
      (e.kind === "goal" && e.team_id === team) || (e.kind === "own_goal" && e.team_id !== team)).length;
    if (goals(report.home_id) !== home || goals(report.away_id) !== away) {
      toast.error("Os gols registrados precisam corresponder ao placar de cada time.");
      return;
    }
    onSubmit(home, away, String(form.get("notes")), events);
  }

  function change(index: number, patch: Partial<ReportEvent>) {
    setEvents((current) => current.map((event, position) => position === index ? { ...event, ...patch } : event));
  }

  return <Card className="p-5">
    <form className="space-y-4" onSubmit={save}>
      <h2 className="font-display text-lg">Registrar placar</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0 break-words text-sm">Gols de {report.home_name}
          <Input name="home" type="number" min={0} max={99} required defaultValue={report.home_score ?? ""} /></label>
        <label className="min-w-0 break-words text-sm">Gols de {report.away_name}
          <Input name="away" type="number" min={0} max={99} required defaultValue={report.away_score ?? ""} /></label>
      </div>
      <div className="space-y-3">
        <h3 className="font-display text-lg">Gols e cartões</h3>
        <p className="text-sm text-muted-foreground">Selecione os jogadores do elenco e registre cada gol do placar. O gol contra vale para o adversário.</p>
        {!roster.length && <p className="text-sm text-muted-foreground">Cadastre os jogadores nos elencos dos times para registrar ocorrências.</p>}
        {events.map((event, index) => <fieldset key={index} className="grid gap-2 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-4">
          <legend className="px-1 text-sm font-medium">Ocorrência {index + 1}</legend>
          <label className="min-w-0 text-sm">Tipo
            <select className={selectClass} value={event.kind} onChange={(e) => change(index, { kind: e.target.value as ReportEvent["kind"] })}>
              {Object.entries(eventTypes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-sm">Time
            <select className={selectClass} value={event.team_id} onChange={(e) => change(index, { team_id: e.target.value, player_id: "" })}>
              {teams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-sm">Jogador
            <select className={selectClass} required value={event.player_id} onChange={(e) => change(index, { player_id: e.target.value })}>
              <option value="" disabled>Selecione</option>
              {roster.filter((player) => player.team_id === event.team_id).map((player) =>
                <option key={player.player_id} value={player.player_id}>{player.player_name}</option>)}
            </select>
          </label>
          <label className="text-sm">Minuto
            <Input className="mt-1" type="number" required min={1} max={999} value={event.minute || ""} onChange={(e) => change(index, { minute: Number(e.target.value) })} />
          </label>
          <Button type="button" size="sm" variant="ghost" className="justify-self-start"
            onClick={() => setEvents((current) => current.filter((_, i) => i !== index))}>Remover ocorrência</Button>
        </fieldset>)}
        <Button type="button" variant="outline" disabled={!roster.length || events.length >= 400}
          onClick={() => setEvents((current) => [...current, { team_id: roster[0].team_id, player_id: "", kind: "goal", minute: 0 }])}>
          Adicionar ocorrência
        </Button>
      </div>
      <label className="block text-sm">Observações (opcional)<Textarea name="notes" maxLength={2000} defaultValue={report.notes ?? ""} /></label>
      <Button type="submit" disabled={working}>Enviar súmula</Button>
    </form>
  </Card>;
}
