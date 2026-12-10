import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { computeVenueSlotPrice, parsePricingRules } from "@/lib/pricing";
import { BookingStripeCheckout } from "@/components/BookingStripeCheckout";

type Search = { city?: string; date?: string; time?: string; field?: string; slot?: string };
export const Route = createFileRoute("/campos")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    city: typeof s.city === "string" ? s.city : undefined,
    date: typeof s.date === "string" && /^\d{4}-\d\d-\d\d$/.test(s.date) ? s.date : undefined,
    time: clock(s.time),
    slot: clock(s.slot),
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
};
function CamposPage() {
  const params = Route.useSearch();
  const navigate = useNavigate();
  const { session, activeProfile, profilesLoaded } = useAuth();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
  const [city, setCity] = useState(params.city ?? "");
  const [date, setDate] = useState(params.date ?? today);
  const [time, setTime] = useState(params.time ?? "");
  const [venues, setVenues] = useState<{ id: string; name: string; city: string | null }[]>([]);
  const [result, setResult] = useState<{ key: string; slots: Slot[]; failed?: boolean }>();
  const [refresh, setRefresh] = useState(0);
  const [checkout, setCheckout] = useState(false);
  const key = JSON.stringify([params.city, params.date, refresh]);
  useEffect(() => {
    supabase
      .from("venues")
      .select("id,name,city")
      .order("name")
      .then(({ data }) => setVenues(data ?? []));
  }, []);
  useEffect(() => {
    setCity(params.city ?? "");
    setDate(params.date ?? today);
    setTime(params.time ?? "");
  }, [params.city, params.date, params.time, today]);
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
          price: computeVenueSlotPrice(
            row.base_price,
            parsePricingRules(row.pricing_rules),
            row.starts_at,
          ).price,
        }));
        if (current) setResult({ key, slots });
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
  const exact = slots.filter((s) => !params.time || s.slot_time === params.time);
  const alternative = !!params.time && !exact.length;
  const distance = (s: Slot) => Math.abs(minutes(s.slot_time) - minutes(params.time!));
  const shown = (alternative ? [...slots] : exact).sort(
    (a, b) =>
      (alternative ? distance(a) - distance(b) : 0) ||
      a.price - b.price ||
      a.slot_time.localeCompare(b.slot_time) ||
      a.field_name.localeCompare(b.field_name),
  );
  const selected = slots.find((s) => s.field_id === params.field && s.slot_time === params.slot);
  const close = () => {
    setCheckout(false);
    void navigate({
      to: "/campos",
      search: { ...params, field: undefined, slot: undefined },
      replace: true,
    });
  };
  const retry = () => setRefresh((n) => n + 1);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <h1 className="font-display text-3xl uppercase tracking-wide">Encontrar um campo</h1>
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
              search: { city: resolved, date, time: time || undefined },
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
          <Button>Buscar campos</Button>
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
      {submitted &&
        (result?.key !== key ? (
          <p role="status">Consultando a agenda…</p>
        ) : result.failed ? (
          <div role="alert">
            Não foi possível consultar a agenda.{" "}
            <Button variant="outline" onClick={retry}>
              Tentar novamente
            </Button>
          </div>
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
                    <p className="text-sm">{[s.address, s.city].filter(Boolean).join(" · ")}</p>
                    <div className="mt-auto pt-3">
                      <p>
                        {params.date?.split("-").reverse().join("/")} · {s.slot_time}
                      </p>
                      <strong>{money.format(s.price)} por 60 min</strong>
                    </div>
                    <Button
                      onClick={() => {
                        setCheckout(false);
                        void navigate({
                          to: "/campos",
                          search: { ...params, field: s.field_id, slot: s.slot_time },
                        });
                      }}
                    >
                      Reservar às {s.slot_time}
                    </Button>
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
                {checkout ? "Pagamento" : "Resumo da reserva"} · {selected.field_name}
              </DialogTitle>
              <DialogDescription>
                {selected.venue_name} · {params.date?.split("-").reverse().join("/")} às{" "}
                {selected.slot_time} · 60 min · {money.format(selected.price)}
              </DialogDescription>
              {checkout ? (
                <BookingStripeCheckout
                  key={selected.starts_at + selected.field_id}
                  subFieldId={selected.field_id}
                  scheduledAt={selected.starts_at}
                  onUnavailable={() => {
                    close();
                    retry();
                  }}
                />
              ) : !session ? (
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
              ) : activeProfile?.type === "player" || activeProfile?.type === "team" ? (
                <Button onClick={() => setCheckout(true)}>Continuar para pagamento</Button>
              ) : (
                <p>Ative um perfil de jogador ou time para reservar.</p>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
