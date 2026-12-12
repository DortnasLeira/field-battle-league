import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CityCombobox } from "@/components/CityCombobox";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Tables } from "@/integrations/supabase/types";
import { availableOn } from "@/lib/refereeAvailability";
import { useProtectedAccess } from "@/lib/useProtectedAccess";

export const Route = createFileRoute("/partida/$id")({
  head: () => ({ meta: [{ title: "Partida — PeladaPro" }] }),
  component: SharedMatch,
});

type Functions = Database["public"]["Functions"];
type Match = Functions["shared_match_details"]["Returns"][number];
type Slot = Functions["search_field_slots"]["Returns"][number];
type Official = Pick<Tables<"referees">, "referee_id" | "display_name" | "city" | "available_days" | "available_times" | "price_per_game">;
const zone = "America/Sao_Paulo";
const clock = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" });
const dateLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: zone, dateStyle: "long", timeStyle: "short" });
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const reservationLabels: Record<string, string> = {
  pending: "Aguardando confirmação do campo", confirmed: "Campo confirmado",
  expired: "Reserva expirada", cancelled: "Reserva cancelada",
};
const refereeLabels: Record<string, string> = {
  pending: "Aguardando resposta do árbitro", confirmed: "Arbitragem confirmada", cancelled: "Solicitação encerrada",
};

function SharedMatch() {
  const { id } = Route.useParams();
  const { session, status } = useProtectedAccess("auth", { redirectBack: "/partida/" + id });
  if (status === "loading" || !session) return <RouteLoadingSkeleton label="Carregando partida" />;
  return <MatchDetails key={id + session.user.id} id={id} />;
}

function MatchDetails({ id }: { id: string }) {
  const [match, setMatch] = useState<Match | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [working, setWorking] = useState(false);
  const load = useCallback(async () => {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
      setLoaded(true);
      return;
    }
    const { data, error } = await supabase.rpc("shared_match_details", { _challenge: id });
    setMatch(data?.[0] ?? null);
    setLoadError(!!error);
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function run(operation: () => PromiseLike<{ error: { message: string } | null }>) {
    setWorking(true);
    try {
      const { error } = await operation();
      if (error) toast.error(error.message);
      await load();
    } finally {
      setWorking(false);
    }
  }

  if (!loaded) return <RouteLoadingSkeleton label="Carregando partida" />;
  if (!match) return <Card className="space-y-3 p-6">
    <h1 className="text-xl font-semibold">{loadError ? "Falha ao carregar a partida" : "Partida indisponível para esta conta"}</h1>
    {loadError && <Button variant="outline" onClick={() => void load()}>Tentar novamente</Button>}
  </Card>;

  const start = match.scheduled_at;
  const [day, time] = start ? clock.format(new Date(start)).split(" ") : ["", ""];
  const booking = match.booking_id;
  const hire = match.hire_id;
  const pending = match.booking_status === "pending";
  const confirmed = match.booking_status === "confirmed";
  const replyBooking = (accept: boolean) => booking && void run(() => supabase.rpc("respond_shared_booking", {
    _challenge: id, _booking: booking, _confirm: accept,
  }));
  const replyOfficial = (accept: boolean) => hire && void run(() => supabase.rpc("respond_shared_referee", {
    _challenge: id, _hire: hire, _accept: accept,
  }));

  return <div className="space-y-5">
    <Button asChild variant="ghost" size="sm">
      {match.league_id
        ? <Link to="/ligas" search={{ liga: match.league_id }}>Voltar para a liga</Link>
        : <Link to="/desafios">Voltar para batalhas</Link>}
    </Button>
    <header>
      <p className="text-sm font-semibold text-primary">
        {match.league_name ? `${match.league_name} · Rodada ${match.league_round}` : "Desafio aceito"}
      </p>
      <h1 className="break-words font-display text-3xl">{match.home_name} × {match.away_name}</h1>
      <p className="text-muted-foreground">{start ? dateLabel.format(new Date(start)) : "Aguardando horário da liga"}</p>
      {match.league_id && <Button asChild variant="outline" size="sm" className="mt-3">
        <Link to="/sumula/$matchId" params={{ matchId: id }}>Abrir súmula</Link>
      </Button>}
    </header>
    <div className="grid items-start gap-4 md:grid-cols-2">
      <Card className="space-y-3 p-5">
        <h2 className="text-xl font-semibold">Campo</h2>
        <p role="status" className="font-semibold">{reservationLabels[match.booking_status ?? ""] ?? "Campo a reservar"}</p>
        {match.venue_name && <p>{match.venue_name} · {match.field_name} · {match.duration_minutes} min</p>}
        {match.address && <p className="text-sm text-muted-foreground">{match.address} · {match.city}</p>}
        {!match.venue_name && match.proposed_location && <p>Local sugerido: {match.proposed_location}</p>}
        {!start && <p className="text-sm text-muted-foreground">O organizador precisa definir o horário na tabela da liga antes da reserva.</p>}
        {start && match.can_coordinate && !pending && !confirmed && <MatchFieldPicker key={start}
          city={match.city ?? ""} day={day} starts={start} busy={working}
          reserve={(slot) => void run(() => supabase.rpc("reserve_shared_match", {
            _challenge: id, _field: slot.field_id, _duration: slot.duration_minutes, _starts_at: slot.starts_at,
          }))}
        />}
        {pending && <p className="text-sm text-muted-foreground">O horário fica bloqueado por até 31 minutos. Reserva de teste, sem cobrança.</p>}
        <div className="flex flex-wrap gap-2">
          {pending && match.can_manage_booking && <Button disabled={working} onClick={() => replyBooking(true)}>Confirmar reserva</Button>}
          {(pending || confirmed) && (match.can_manage_booking || match.can_coordinate) &&
            <Button variant="outline" disabled={working} onClick={() => replyBooking(false)}>Cancelar reserva</Button>}
        </div>
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="text-xl font-semibold">Arbitragem</h2>
        <p role="status" className="font-semibold">{refereeLabels[match.hire_status ?? ""] ?? "Árbitro a solicitar"}</p>
        {match.referee_name && <p>{match.referee_name}{match.referee_price == null ? "" : " · " + money.format(match.referee_price)}</p>}
        {match.can_coordinate && !confirmed && <p className="text-sm text-muted-foreground">O campo precisa estar confirmado para solicitar arbitragem.</p>}
        {match.can_coordinate && confirmed && (!match.hire_status || match.hire_status === "cancelled") &&
          <OfficialPicker day={day} time={time} city={match.city} busy={working}
            request={(official) => void run(() => supabase.rpc("request_shared_referee", { _challenge: id, _referee: official }))}
          />}
        {match.can_reply_as_referee && match.hire_status === "pending" && <div className="flex flex-wrap gap-2">
          <Button disabled={working} onClick={() => replyOfficial(true)}>Aceitar arbitragem</Button>
          <Button variant="outline" disabled={working} onClick={() => replyOfficial(false)}>Recusar</Button>
        </div>}
      </Card>
    </div>
  </div>;
}

function MatchFieldPicker({ city: originalCity, day, starts, busy, reserve }: {
  city: string; day: string; starts: string; busy: boolean; reserve: (slot: Slot) => void;
}) {
  const [city, setCity] = useState(originalCity);
  const [results, setResults] = useState<Slot[] | null>(null);
  const [loading, setLoading] = useState(false);
  async function search() {
    setLoading(true);
    const { data, error } = await supabase.rpc("search_field_slots", { _city: city, _day: day });
    if (error) toast.error(error.message);
    else setResults(data.filter((slot) => Date.parse(slot.starts_at) === Date.parse(starts)));
    setLoading(false);
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <CityCombobox className="w-full sm:flex-1" value={city} onChange={(value) => { setCity(value); setResults(null); }} disabled={loading || busy} />
      <Button variant="outline" disabled={loading || busy || !city} onClick={() => void search()}>Buscar campos livres</Button>
    </div>
    {results?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum campo livre nesse horário.</p>}
    {results?.map((slot) => <div key={slot.field_id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
      <div><p className="font-medium">{slot.field_name}</p><p className="text-sm text-muted-foreground">{slot.venue_name} · {slot.duration_minutes} min</p></div>
      <Button size="sm" disabled={busy || loading} onClick={() => reserve(slot)}>Reservar {slot.field_name}</Button>
    </div>)}
  </div>;
}

function OfficialPicker({ day, time, city, busy, request }: {
  day: string; time: string; city: string | null; busy: boolean; request: (official: string) => void;
}) {
  const [officials, setOfficials] = useState<Official[] | null>(null);
  const [loading, setLoading] = useState(false);
  async function search() {
    setLoading(true);
    const { data, error } = await supabase.from("referees")
      .select("referee_id,display_name,city,available_days,available_times,price_per_game")
      .eq("active", true).order("display_name");
    if (error) toast.error(error.message);
    else setOfficials(data.filter((r) => (!r.available_days?.length || availableOn(r.available_days, day))
      && (!r.available_times?.length || r.available_times.includes(time)))
      .sort((a, b) => Number(b.city === city) - Number(a.city === city)));
    setLoading(false);
  }
  return <div className="space-y-3">
    <Button variant="outline" disabled={busy || loading} onClick={() => void search()}>Buscar árbitros disponíveis</Button>
    {officials?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum árbitro disponível nesse horário.</p>}
    {officials?.map((r) => <div key={r.referee_id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
      <div><p className="font-medium">{r.display_name}</p><p className="text-sm text-muted-foreground">{r.city || "Cidade a combinar"} · {money.format(r.price_per_game)}</p></div>
      <Button size="sm" disabled={busy || loading} onClick={() => request(r.referee_id)}>Solicitar {r.display_name}</Button>
    </div>)}
  </div>;
}
