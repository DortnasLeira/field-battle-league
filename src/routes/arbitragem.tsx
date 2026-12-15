import { LocalReservationList } from "@/components/LocalReservationList";
import { availableOn } from "@/lib/refereeAvailability";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Award, Check, X, Settings, Clock, Calendar } from "lucide-react";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { useProtectedAccess } from "@/lib/useProtectedAccess";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";

type DbHire = {
  match_id: string | null;
  matches?: { league_competition_id: string | null } | null;
  id: string;
  referee_id: string;
  referee_name: string;
  requester_user_id: string;
  requester_name: string | null;
  requester_profile_type: string;
  hire_date: string;
  hire_time: string;
  price: number | null;
  message: string | null;
  status: "pending" | "confirmed" | "cancelled";
  created_at: string;
};

type RefereeAvail = {
  city: string | null;
  available_days: string[];
  available_times: string[];
};

export const Route = createFileRoute("/arbitragem")({
  head: () => ({
    meta: [
      { title: "Arbitragem — PeladaPro" },
      { name: "description", content: "Pedidos recebidos e súmulas digitais para arbitrar." },
    ],
  }),
  component: ArbitragemPage,
});

function ArbitragemPage() {
  const access = useProtectedAccess("referee", {
    redirectBack: "/arbitragem",
    deniedMessage: "Esta área é exclusiva para árbitros.",
  });
  const userId = access.status === "ready" ? access.session.user.id : undefined;
  const [dbHires, setDbHires] = useState<DbHire[]>([]);
  const [loadingHires, setLoadingHires] = useState(true);
  const [hireError, setHireError] = useState(false);
  const [updating, setUpdating] = useState<string | null>(null);
  const [avail, setAvail] = useState<RefereeAvail | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("referees")
        .select("city, available_days, available_times")
        .eq("referee_id", userId)
        .maybeSingle();
      if (!cancelled && data) {
        setAvail({
          city: data.city,
          available_days: data.available_days ?? [],
          available_times: data.available_times ?? [],
        });
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  const loadHires = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from("referee_hires")
      .select("*,matches!referee_hires_match_id_fkey(league_competition_id)")
      .eq("referee_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    setHireError(!!error);
    if (!error) setDbHires((data ?? []) as DbHire[]);
    setLoadingHires(false);
  }, [userId]);

  useEffect(() => { void loadHires(); }, [loadHires]);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`referee_hires_${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "referee_hires", filter: `referee_id=eq.${userId}` },
        (payload) => {
          const h = payload.new as DbHire;
          setDbHires((cur) => [h, ...cur.filter((x) => x.id !== h.id)]);
          const days = avail?.available_days ?? [];
          const times = avail?.available_times ?? [];
          const compatible =
            (days.length === 0 || availableOn(days, h.hire_date)) &&
            (times.length === 0 || times.includes(h.hire_time));
          if (compatible) {
            toast.success("🟨 Novo pedido compatível!", {
              description: `${h.requester_name ?? "Solicitante"} · ${new Date(h.hire_date + "T12:00:00").toLocaleDateString("pt-BR")} ${h.hire_time}`,
            });
          } else {
            toast("Novo pedido recebido", {
              description: `${h.requester_name ?? "Solicitante"} · ${new Date(h.hire_date + "T12:00:00").toLocaleDateString("pt-BR")} ${h.hire_time} (fora da sua disponibilidade)`,
            });
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "referee_hires", filter: `referee_id=eq.${userId}` },
        () => loadHires(),
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [userId, avail?.available_days?.join(","), avail?.available_times?.join(",")]);

  const updateHire = async (id: string, status: "confirmed" | "cancelled") => {
    if (!userId || updating) return;
    setUpdating(id);
    try {
      const { error } = await supabase.from("referee_hires").update({ status })
        .eq("id", id).eq("referee_id", userId).eq("status", "pending").is("match_id", null).select("id").single();
      if (error) {
        toast.error("Falha ao atualizar pedido.", { description: error.message });
        return;
      }
      toast.success(status === "confirmed" ? "Pedido aceito." : "Pedido recusado.");
      await loadHires();
    } finally {
      setUpdating(null);
    }
  };

  if (access.status !== "ready") return <RouteLoadingSkeleton label="Carregando arbitragem" />;

  const dbPending = dbHires.filter((hire) => hire.status === "pending");
  const confirmed = dbHires.filter((hire) => hire.status === "confirmed");
  const cancelled = dbHires.filter((hire) => hire.status === "cancelled");

  const isCompatible = (h: DbHire) => {
    const days = avail?.available_days ?? [];
    const times = avail?.available_times ?? [];
    return (days.length === 0 || availableOn(days, h.hire_date)) &&
           (times.length === 0 || times.includes(h.hire_time));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl uppercase tracking-wide sm:text-4xl flex items-center gap-3">
            <Award className="h-8 w-8 text-referee" /> Arbitragem
          </h1>
          <p className="text-sm text-muted-foreground">
            Pedidos de contratação, jogos confirmados e súmulas para assinar.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="border-referee/40 text-referee hover:bg-referee/10">
          <Link to="/perfil" search={{ editar: true }}><Settings className="mr-1 h-4 w-4" /> Configurar perfil</Link>
        </Button>
      </div>

      <LocalReservationList role="referee" id={userId} />
      {hireError && <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
        <p role="alert">Não foi possível carregar as solicitações.</p>
        <Button variant="outline" onClick={() => void loadHires()}>Tentar novamente</Button>
      </Card>}
      {loadingHires ? <p role="status">Carregando solicitações…</p> : !hireError && <Section
        title="Solicitações recebidas"
        count={dbPending.length}
        empty="Nenhuma solicitação direta no momento."
      >
        <div className="grid gap-3 md:grid-cols-2">
          {dbPending.map((h) => (
            <DbHireCard
              key={h.id}
              hire={h}
              compatible={isCompatible(h)}
              updating={updating !== null}
              onAccept={() => updateHire(h.id, "confirmed")}
              onDecline={() => updateHire(h.id, "cancelled")}
            />
          ))}
        </div>
      </Section>}

      <Section title="Arbitragens confirmadas" count={confirmed.length} empty="Nenhuma arbitragem confirmada.">
        <div className="grid gap-3 md:grid-cols-2">
          {confirmed.map((hire) => (
            <Card key={hire.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-semibold">{hire.requester_name ?? "Solicitante"}</p>
                <p className="text-sm text-muted-foreground">{formatHireDate(hire)} · Confirmada</p>
              </div>
              {hire.match_id && <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm"><Link to="/partida/$id" params={{ id: hire.match_id }}>Abrir partida</Link></Button>
                {hire.matches?.league_competition_id && <Button asChild size="sm">
                  <Link to="/sumula/$matchId" params={{ matchId: hire.match_id }}>Abrir súmula</Link>
                </Button>}
              </div>}
            </Card>
          ))}
        </div>
      </Section>
      {cancelled.length > 0 && <Section title="Arbitragens canceladas" count={cancelled.length} empty="">
        <div className="grid gap-3 md:grid-cols-2">
          {cancelled.map((hire) => <Card key={hire.id} className="p-4">
            <p className="font-semibold">{hire.requester_name ?? "Solicitante"}</p>
            <p className="text-sm text-muted-foreground">{formatHireDate(hire)} · Cancelada</p>
          </Card>)}
        </div>
      </Section>}
    </div>
  );
}

function Section({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-3 flex items-baseline gap-2">
        <h2 className="font-display text-lg uppercase tracking-wide">{title}</h2>
        <span className="font-mono text-[11px] text-muted-foreground">({count})</span>
      </div>
      {count === 0 ? (
        <Card className="border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">{empty}</Card>
      ) : (
        children
      )}
    </div>
  );
}

function formatHireDate(hire: DbHire) {
  return new Date(hire.hire_date + "T12:00:00").toLocaleDateString("pt-BR") + " · " + hire.hire_time;
}

function DbHireCard({
  hire,
  compatible,
  updating,
  onAccept,
  onDecline,
}: {
  hire: DbHire;
  compatible: boolean;
  updating: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    <Card className={cn("p-4", compatible ? "border-referee/40 bg-referee/5 shadow-glow-referee" : "border-border bg-card")}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
            {hire.requester_profile_type === "field" ? "Campo" : "Time"} solicitante
          </div>
          <div className="text-sm font-semibold">{hire.requester_name ?? "—"}</div>
        </div>
        <Badge variant="outline" className={compatible ? "border-referee/40 text-referee" : "border-warning/40 text-warning"}>
          {compatible ? "Compatível" : "Fora da disponibilidade"}
        </Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded border border-border bg-surface p-2">
          <div className="font-mono text-[9px] uppercase text-muted-foreground"><Calendar className="mr-0.5 inline h-3 w-3" /> Data</div>
          <div>{new Date(hire.hire_date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" })}</div>
        </div>
        <div className="rounded border border-border bg-surface p-2">
          <div className="font-mono text-[9px] uppercase text-muted-foreground"><Clock className="mr-0.5 inline h-3 w-3" /> Horário</div>
          <div>{hire.hire_time}</div>
        </div>
      </div>
      {hire.price != null && (
        <div className="mt-2 text-xs text-muted-foreground">Valor proposto: <span className="font-semibold text-foreground">R$ {Number(hire.price).toFixed(2)}</span></div>
      )}
      {hire.message && (
        <p className="mt-2 rounded-md bg-surface px-2 py-1.5 text-xs italic text-muted-foreground">"{hire.message}"</p>
      )}
      {hire.match_id ? <Button asChild size="sm" className="mt-3">
        <Link to="/partida/$id" params={{ id: hire.match_id }}>Abrir partida</Link>
      </Button> : <div className="mt-3 flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" disabled={updating} onClick={onDecline}>
          <X className="mr-1 h-4 w-4" /> Recusar
        </Button>
        <Button size="sm" className="flex-1 bg-gradient-referee text-referee-foreground shadow-glow-referee" disabled={updating} onClick={onAccept}>
          <Check className="mr-1 h-4 w-4" /> Aceitar
        </Button>
      </div>}
    </Card>
  );
}

