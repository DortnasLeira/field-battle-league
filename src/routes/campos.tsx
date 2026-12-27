import { RefreshDataAction } from "@/components/RefreshDataAction";
import { LocalBookingSimulation } from "@/components/LocalBookingSimulation";
import { distanceKm, type Coordinates } from "@/lib/venueDistance";
import { venueAmenities } from "@/lib/venueAmenities";
import { Search as SearchIcon, MapPin, Clock } from "lucide-react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { computeVenueSlotPrice, parsePricingRules } from "@/lib/pricing";
import { BookingStripeCheckout } from "@/components/BookingStripeCheckout";

type Search = {
  surface?: string;
  period?: string;
  amenities?: string;
  city?: string;
  date?: string;
  time?: string;
  field?: string;
  slot?: string;
  repeat?: boolean;
};
export const Route = createFileRoute("/campos")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    surface: typeof s.surface === "string" ? s.surface : undefined,
    period: typeof s.period === "string" ? s.period : undefined,
    amenities: typeof s.amenities === "string" ? s.amenities : undefined,
    city: typeof s.city === "string" ? s.city : undefined,
    date: typeof s.date === "string" && /^\d{4}-\d\d-\d\d$/.test(s.date) ? s.date : undefined,
    time: clock(s.time),
    slot: clock(s.slot),
    repeat: s.repeat === true || undefined,
    field: typeof s.field === "string" ? s.field : undefined,
  }),
  head: () => ({ meta: [{ title: "Encontrar um campo — PeladaPro" }] }),
  component: CamposPage,
});

function clock(value: unknown) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : undefined;
}
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const formats: Record<string, string> = {
  society: "Society",
  areia: "Areia",
  sintetico: "Sintético",
  salao: "Salão",
};
function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}
type Slot = {
  field_id: string;
  field_name: string;
  venue_name: string;
  address: string | null;
  city: string;
  field_type: string;
  photo_url: string | null;
  slot_time: string;
  starts_at: string;
  price: number;
  duration_minutes: number;
};
function slotPrice(row: { duration_minutes: number; base_price: number; pricing_rules: unknown; starts_at: string }) {
  return Array.from(
      { length: row.duration_minutes === 120 ? 2 : 1 },
      (_, hour) =>
        computeVenueSlotPrice(
          row.base_price,
          parsePricingRules(row.pricing_rules),
          new Date(new Date(row.starts_at).getTime() + hour * 3_600_000).toISOString(),
        ).price,
    ).reduce((sum, price) => sum + Math.round(price * 100), 0) / 100;
}

function CamposPage() {
  const params = Route.useSearch();
  const navigate = useNavigate();
  const { session, activeProfile, profilesLoaded } = useAuth();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
  const [interactive, setInteractive] = useState(false);
  useEffect(() => setInteractive(true), []);
  const [city, setCity] = useState(params.city ?? "");
  const [date, setDate] = useState(params.date ?? today);
  const [time, setTime] = useState(params.time ?? "");
  const [surface, setSurface] = useState(params.surface ?? "");
  const [period, setPeriod] = useState(params.period ?? "");
  const [amenities, setAmenities] = useState<string[]>(params.amenities?.split("|") ?? []);
  const [fieldVenues, setFieldVenues] = useState<Record<string, string>>({});
  const [origin, setOrigin] = useState<Coordinates | null>(null);
  const [radius, setRadius] = useState("");
  const [locationStatus, setLocationStatus] = useState("");
  const [locating, setLocating] = useState(false);
  const [localSimulation, setLocalSimulation] = useState(false);
  useEffect(() => {
    setLocalSimulation(
      import.meta.env.DEV && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname),
    );
  }, []);
  const [venues, setVenues] = useState<
    {
      id: string;
      name: string;
      city: string | null;
      amenities?: string[];
      latitude?: number | null;
      longitude?: number | null;
    }[]
  >([]);
  const [result, setResult] = useState<{ key: string; slots: Slot[]; failed?: boolean; updatedAt?: number }>();
  const [refresh, setRefresh] = useState(0);
  const [localAgenda, setLocalAgenda] = useState<
    Record<string, { id: string; starts: number; duration: number }[]>
  >({});
  const [agendaCheck, setAgendaCheck] = useState<{ key: string; failed: boolean }>();
  const [checkout, setCheckout] = useState(false);
  const key = JSON.stringify([params.city, params.date, refresh]);
  useEffect(() => {
    supabase
      .from("venues")
      .select("id,name,city,amenities,latitude,longitude")
      .order("name")
      .then(async ({ data, error }) => {
        if (!error) {
          setVenues(data ?? []);
          return;
        }
        const { data: withAmenities } = await supabase
          .from("venues")
          .select("id,name,city,amenities")
          .order("name");
        if (withAmenities) {
          setVenues(withAmenities);
          return;
        }
        const { data: legacy } = await supabase.from("venues").select("id,name,city").order("name");
        setVenues(legacy ?? []);
      });
    supabase
      .from("sub_fields")
      .select("id,venue_id")
      .eq("active", true)
      .then(({ data }) => {
        setFieldVenues(Object.fromEntries((data ?? []).map((field) => [field.id, field.venue_id])));
      });
  }, []);
  useEffect(() => {
    setCity(params.city ?? "");
    setDate(params.date ?? today);
    setTime(params.time ?? "");
    setSurface(params.surface ?? "");
    setPeriod(params.period ?? "");
    setAmenities(params.amenities?.split("|") ?? []);
  }, [
    params.city,
    params.date,
    params.time,
    params.surface,
    params.period,
    params.amenities,
    today,
  ]);
  useEffect(() => {
    if (!params.city || !params.date) return;
    let current = true;
    async function load() {
      try {
        const { data, error } = await supabase.rpc("search_field_slots", {
          _city: params.city!,
          _day: params.date!,
        });
        if (error) throw error;
        const slots = (data ?? []).map((row) => ({
          ...row,
          price: slotPrice(row),
        }));
        if (current) setResult({ key, slots, updatedAt: Date.now() });
      } catch {
        if (current) setResult({ key, slots: [], failed: true });
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [key, params.city, params.date]);
  const submitted = !!params.city && !!params.date;
  const slots = result?.key === key ? result.slots : [];
  const fieldsKey = [...new Set(slots.map((slot) => slot.field_id))].join("|");
  const agendaKey = JSON.stringify([key, fieldsKey]);
  useEffect(() => {
    if (!localSimulation || !fieldsKey) return;
    const controller = new AbortController();
    async function loadAgenda() {
      try {
        const entries = await Promise.all(
          fieldsKey.split("|").map(async (field) => {
            const res = await fetch("/__local_booking/agenda?field=" + encodeURIComponent(field), {
              signal: controller.signal,
            });
            if (!res.ok) throw new Error("Agenda local indisponível.");
            return [field, await res.json()] as const;
          }),
        );
        if (!controller.signal.aborted) {
          setLocalAgenda(Object.fromEntries(entries));
          setAgendaCheck({ key: agendaKey, failed: false });
        }
      } catch {
        if (!controller.signal.aborted) setAgendaCheck({ key: agendaKey, failed: true });
      }
    }
    void loadAgenda();
    const timer = window.setInterval(loadAgenda, 3000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [localSimulation, fieldsKey, agendaKey]);
  function blockedInLocalAgenda(slot: Slot) {
    if (!localSimulation) return false;
    const start = Date.parse(slot.starts_at);
    const ownId = window.localStorage.getItem(
      "peladapro:test-booking:" + session?.user.id + ":" + slot.field_id + ":" + slot.starts_at,
    );
    return (
      localAgenda[slot.field_id]?.some(
        (booking) =>
          booking.id !== ownId &&
          booking.starts < start + slot.duration_minutes * 60_000 &&
          booking.starts + booking.duration * 60_000 > start,
      ) ?? false
    );
  }
  const venueById = new Map(venues.map((venue) => [venue.id, venue]));
  const venueDistances = new Map(
    venues.flatMap((venue) =>
      origin && venue.latitude != null && venue.longitude != null
        ? [
            [
              venue.id,
              distanceKm(origin, { latitude: venue.latitude, longitude: venue.longitude }),
            ] as const,
          ]
        : [],
    ),
  );
  const fieldDistance = (slot: Slot) => venueDistances.get(fieldVenues[slot.field_id]);
  const locate = () => {
    if (!navigator.geolocation) {
      setLocationStatus("A localização não está disponível neste navegador.");
      return;
    }
    setLocating(true);
    setLocationStatus("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setOrigin({ latitude: coords.latitude, longitude: coords.longitude });
        setRadius((current) => current || "10");
        setLocating(false);
      },
      () => {
        setLocationStatus(
          "Não foi possível obter a localização. Você ainda pode buscar por cidade.",
        );
        setLocating(false);
      },
      { timeout: 10000, maximumAge: 60000 },
    );
  };
  const options = slots.filter((slot) => {
    const hour = minutes(slot.slot_time) / 60;
    const slotPeriod = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
    const venue = venueById.get(fieldVenues[slot.field_id]);
    const km = fieldDistance(slot);
    return (
      !blockedInLocalAgenda(slot) &&
      (!radius || (km !== undefined && km <= Number(radius))) &&
      (!params.surface || params.surface === slot.field_type) &&
      (!params.period || params.period === slotPeriod) &&
      (!params.amenities ||
        params.amenities.split("|").every((item) => venue?.amenities?.includes(item)))
    );
  });
  const exact = options.filter((s) => !params.time || s.slot_time === params.time);
  const alternative = !!params.time && !exact.length;
  const distance = (s: Slot) => Math.abs(minutes(s.slot_time) - minutes(params.time!));
  const shown = (alternative ? [...options] : exact).sort(
    (a, b) =>
      (alternative ? distance(a) - distance(b) : 0) ||
      a.price - b.price ||
      a.slot_time.localeCompare(b.slot_time) ||
      a.field_name.localeCompare(b.field_name),
  );
  const requestedSlot = slots.find((s) => s.field_id === params.field && s.slot_time === params.slot);
  const weeklyBooking = params.repeat && localSimulation;
  const agendaReady = agendaCheck?.key === agendaKey && !agendaCheck.failed;
  const selected = !params.repeat || (weeklyBooking && agendaReady && requestedSlot && !blockedInLocalAgenda(requestedSlot))
    ? requestedSlot : undefined;
  const fieldSlots = selected
    ? options
        .filter((slot) => slot.field_id === selected.field_id)
        .sort((a, b) => a.slot_time.localeCompare(b.slot_time))
    : [];
  const close = () => {
    setCheckout(false);
    void navigate({
      to: "/campos",
      search: { ...params, field: undefined, slot: undefined, repeat: undefined },
      replace: true,
    });
  };
  const retry = () => setRefresh((n) => n + 1);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="brand-page-heading">
        <MapPin aria-hidden="true" />
        <div>
          <h1 className="font-display text-3xl uppercase">Encontrar um campo</h1>
          <p className="text-sm text-muted-foreground">
            Compare horários, valores e estrutura das arenas da sua cidade.
          </p>
        </div>
      </header>
      <Card className="p-4 sm:p-6">
        <form
          className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            setCheckout(false);
            retry();
            const typed = city.trim().toLocaleLowerCase("pt-BR");
            const matches = [...new Set(venues.flatMap((v) => (v.city ? [v.city] : [])))].filter(
              (c) => c.split("/")[0].trim().toLocaleLowerCase("pt-BR") === typed,
            );
            const resolved = matches.length === 1 ? matches[0] : city.trim();
            void navigate({
              to: "/campos",
              search: {
                city: resolved,
                date,
                time: time || undefined,
                surface: surface || undefined,
                period: period || undefined,
                amenities: amenities.join("|") || undefined,
              },
            });
          }}
        >
          <label>
            Cidade
            <Input
              required
              list="venue-cities"
              value={city}
              placeholder="Ex.: Campinas/SP"
              onChange={(e) => setCity(e.target.value)}
            />
          </label>
          <datalist id="venue-cities">
            {[...new Set(venues.map((v) => v.city).filter(Boolean))].map((c) => (
              <option key={c} value={c!} />
            ))}
          </datalist>
          <label>
            Data
            <Input
              required
              type="date"
              min={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            Horário (opcional)
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <div>
            <label htmlFor="field-period">Período</label>
            <select
              id="field-period"
              className="h-9 w-full rounded-lg border px-2"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="">Todos os períodos</option>
              <option value="morning">Manhã</option>
              <option value="afternoon">Tarde</option>
              <option value="evening">Noite</option>
            </select>
          </div>
          <div>
            <label htmlFor="field-surface">Piso</label>
            <select
              id="field-surface"
              className="h-9 w-full rounded-lg border px-2"
              value={surface}
              onChange={(e) => setSurface(e.target.value)}
            >
              <option value="">Todos os pisos</option>
              {Object.entries(formats).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="button" variant="outline" size="sm" disabled={locating} onClick={locate}>
              <MapPin aria-hidden="true" />
              {locating
                ? "Localizando…"
                : origin
                  ? "Atualizar minha localização"
                  : "Usar minha localização"}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              Distância
              <select
                aria-label="Distância"
                className="rounded-lg border p-2"
                value={radius}
                disabled={!origin}
                onChange={(e) => setRadius(e.target.value)}
              >
                <option value="">Qualquer distância</option>
                {[2, 5, 10, 20, 50].map((km) => (
                  <option key={km} value={km}>
                    Até {km} km
                  </option>
                ))}
              </select>
            </label>
            {locationStatus && (
              <p role="status" className="w-full text-sm">
                {locationStatus}
              </p>
            )}
            {radius && (
              <p className="w-full text-xs text-muted-foreground">
                Distância em linha reta. Apenas arenas com coordenadas cadastradas.
              </p>
            )}
            {venueAmenities.map((item) => (
              <Button
                key={item}
                type="button"
                size="sm"
                variant={amenities.includes(item) ? "default" : "outline"}
                aria-pressed={amenities.includes(item)}
                onClick={() =>
                  setAmenities((items) =>
                    items.includes(item)
                      ? items.filter((value) => value !== item)
                      : [...items, item],
                  )
                }
              >
                {item}
              </Button>
            ))}
          </div>
          <Button disabled={!interactive}>
            <SearchIcon aria-hidden="true" /> Buscar campos
          </Button>
        </form>
      </Card>
      {!submitted && venues.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-xl">Explorar complexos</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {venues.map((v) => (
              <Link
                className="rounded-lg border p-3 hover:bg-muted"
                key={v.id}
                to="/complexo/$id"
                params={{ id: v.id }}
              >
                {v.name} · {v.city}
              </Link>
            ))}
          </div>
        </section>
      )}
      {weeklyBooking && result?.key === key && !result.failed && !selected && (
        <Card className="space-y-2 p-4" role="status">
          <p>{!requestedSlot || (agendaReady && blockedInLocalAgenda(requestedSlot))
            ? "O campo e horário da última reserva estão indisponíveis para a data selecionada. Escolha outro horário ou ajuste a data."
            : agendaCheck?.key === agendaKey && agendaCheck.failed
              ? "Não foi possível verificar a agenda local. Atualize a busca para tentar novamente."
              : "Verificando a disponibilidade para a próxima pelada…"}</p>
        </Card>
      )}
      {submitted && (
        <RefreshDataAction busy={result?.key !== key} updatedAt={result?.key === key ? result.updatedAt : undefined} onRefresh={retry} />
      )}
      {submitted &&
        (result?.key !== key ? (
          <p role="status">Consultando a agenda…</p>
        ) : result.failed ? (
          <div role="alert">Não foi possível consultar a agenda.</div>
        ) : (
          <section>
            <h2 className="mb-4 font-display text-xl">
              {!shown.length
                ? "Nenhum horário livre neste dia."
                : alternative
                  ? "Horários mais próximos de " + params.time
                  : "Campos livres · menor preço primeiro"}
            </h2>
            {params.field && !selected && (
              <p role="status">
                Esse horário já não está disponível. Escolha outro campo ou horário.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((s) => (
                <Card key={s.field_id + s.starts_at} className="flex flex-col overflow-hidden">
                  {s.photo_url && (
                    <img
                      src={s.photo_url}
                      alt={s.field_name}
                      className="h-36 w-full object-cover"
                    />
                  )}
                  <div className="flex flex-1 flex-col gap-2 p-4">
                    <p className="text-xs text-muted-foreground">
                      {s.venue_name} · {formats[s.field_type] ?? s.field_type}
                    </p>
                    <h3 className="font-display text-xl">{s.field_name}</h3>
                    {fieldDistance(s) !== undefined && (
                      <p className="text-sm text-muted-foreground">
                        {fieldDistance(s)?.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km
                        de você
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {venues
                        .find((v) => v.id === fieldVenues[s.field_id])
                        ?.amenities?.map((item) => (
                          <span
                            key={item}
                            className="rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground"
                          >
                            {item}
                          </span>
                        ))}
                    </div>
                    <p className="text-sm">{[s.address, s.city].filter(Boolean).join(" · ")}</p>
                    <div className="mt-auto pt-3">
                      <p>
                        {params.date?.split("-").reverse().join("/")} · {s.slot_time}
                      </p>
                      <strong>
                        {money.format(s.price)} por {s.duration_minutes} min
                      </strong>
                    </div>
                    <Button
                      onClick={() => {
                        setCheckout(false);
                        void navigate({
                          to: "/campos",
                          search: { ...params, field: s.field_id, slot: s.slot_time, repeat: undefined },
                        });
                      }}
                    >
                      Reservar às {s.slot_time}
                    </Button>
                    {fieldVenues[s.field_id] && (
                      <Button asChild variant="outline" size="sm">
                        <Link to="/complexo/$id" params={{ id: fieldVenues[s.field_id] }}>
                          Ver detalhes da arena
                        </Link>
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </section>
        ))}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          {selected && (
            <>
              <DialogTitle>
                {checkout ? "Pagamento" : "Reserva instantânea"} · {selected.field_name}
              </DialogTitle>
              <DialogDescription>
                {selected.venue_name} · {params.date?.split("-").reverse().join("/")} às{" "}
                {selected.slot_time} · {selected.duration_minutes} min ·{" "}
                {money.format(selected.price)}
              </DialogDescription>
              {!checkout && fieldSlots.length > 1 && (
                <fieldset>
                  <legend className="mb-2 font-semibold">Horários livres neste campo</legend>
                  <div className="flex flex-wrap gap-2">
                    {fieldSlots.map((slot) => (
                      <Button
                        key={slot.starts_at}
                        size="sm"
                        variant={slot.slot_time === selected.slot_time ? "default" : "outline"}
                        aria-pressed={slot.slot_time === selected.slot_time}
                        onClick={() =>
                          void navigate({
                            to: "/campos",
                            search: { ...params, slot: slot.slot_time },
                            replace: true,
                          })
                        }
                      >
                        {slot.slot_time} · {money.format(slot.price)}
                      </Button>
                    ))}
                  </div>
                </fieldset>
              )}
              {!session ? (
                <Button
                  onClick={() =>
                    void navigate({
                      to: "/auth",
                      search: { redirect: window.location.pathname + window.location.search },
                    })
                  }
                >
                  Entrar para reservar
                </Button>
              ) : !profilesLoaded ? (
                <p>Carregando perfil…</p>
              ) : activeProfile?.type !== "player" && activeProfile?.type !== "team" ? (
                <p>Ative um perfil de jogador ou time para reservar.</p>
              ) : localSimulation ? (
                <LocalBookingSimulation
                  key={selected.field_id + selected.starts_at + session.user.id}
                  price={selected.price}
                  fieldId={selected.field_id}
                  durationMinutes={selected.duration_minutes}
                  fieldName={selected.field_name}
                  venueName={selected.venue_name}
                  playerId={session.user.id}
                  startsAt={selected.starts_at}
                  beforeReserve={weeklyBooking ? async () => {
                    const { data, error } = await supabase.rpc("search_field_slots", {
                      _city: selected.city,
                      _day: params.date!,
                    });
                    if (error) throw new Error("Não foi possível verificar a disponibilidade. Tente novamente.");
                    const current = data?.find((slot) => slot.field_id === selected.field_id && slot.slot_time === selected.slot_time);
                    if (!current || Date.parse(current.starts_at) !== Date.parse(selected.starts_at) ||
                      current.duration_minutes !== selected.duration_minutes || slotPrice(current) !== selected.price) {
                      toast.info("O horário ou o preço mudou. Confira a agenda atualizada.");
                      retry();
                      return false;
                    }
                    return true;
                  } : undefined}
                />
              ) : checkout ? (
                <BookingStripeCheckout
                  key={selected.starts_at + selected.field_id}
                  subFieldId={selected.field_id}
                  scheduledAt={selected.starts_at}
                  onUnavailable={() => {
                    close();
                    retry();
                  }}
                />
              ) : (
                <Button onClick={() => setCheckout(true)}>Continuar para pagamento</Button>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
