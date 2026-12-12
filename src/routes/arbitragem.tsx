import { LocalReservationList } from "@/components/LocalReservationList";
import { availableOn } from "@/lib/refereeAvailability";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Award, Check, X, FileSignature, Trophy, Lock, CheckCircle2, Settings, Bell, Clock, Calendar } from "lucide-react";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { TeamBadge } from "@/components/TeamBadge";
import { useStore } from "@/lib/store";
import { useAuth, isBusinessAccount } from "@/lib/auth";
import { useProtectedAccess } from "@/lib/useProtectedAccess";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { REFEREE_ACHIEVEMENTS } from "@/lib/refereeAchievements";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import type { Challenge } from "@/lib/mockData";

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
  const { activeProfile, accountType, profiles } = useAuth();
  const { challenges, matches, referees, currentRefereeId } = useStore();

  const isReferee =
    isBusinessAccount(accountType) && profiles.some((p) => p.type === "referee");

  // Demo: usa o árbitro mock vinculado à conta. Em produção, viria do perfil ativo.
  const me =
    referees.find((r) => r.name === (activeProfile?.name ?? "")) ??
    referees.find((r) => r.id === currentRefereeId);
  const myRefId = me?.id ?? currentRefereeId;

  const myRequests = challenges.filter((c) => c.refereeRequest?.refereeId === myRefId);
  const pending = myRequests.filter((c) => c.refereeRequest?.status === "pending");
  const accepted = myRequests.filter((c) => c.refereeRequest?.status === "accepted");
  const myMatches = matches.filter((m) => m.refereeId === myRefId);
  const toSign = myMatches.filter((m) => !m.signedByReferee);

  const { acceptRefereeRequest, declineRefereeRequest } = useStore.getState();

  // ===== Pedidos reais (DB) + notificações em tempo real =====
  const userId = access.status === "ready" && isReferee ? access.session?.user.id : undefined;
  const [dbHires, setDbHires] = useState<DbHire[]>([]);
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

  const loadHires = async () => {
    if (!userId) return;
    const { data } = await supabase
      .from("referee_hires")
      .select("*,matches!referee_hires_match_id_fkey(league_competition_id)")
      .eq("referee_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    setDbHires((data ?? []) as DbHire[]);
  };

  useEffect(() => { loadHires(); }, [userId]);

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
    const { error } = await supabase.from("referee_hires").update({ status }).eq("id", id);
    if (error) return toast.error("Falha ao atualizar pedido.", { description: error.message });
    toast.success(status === "confirmed" ? "Pedido aceito." : "Pedido recusado.");
    loadHires();
  };

  if (access.status === "loading") {
    return <RouteLoadingSkeleton label="Carregando arbitragem" />;
  }

  // O guard global já redireciona quem não é árbitro. Este fallback evita flash de conteúdo.
  if (!isReferee) {
    return (
      <Card className="border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Esta área é exclusiva para árbitros.
      </Card>
    );
  }
  const dbPending = dbHires.filter((h) => h.status === "pending");

  const isCompatible = (h: DbHire) => {
    const days = avail?.available_days ?? [];
    const times = avail?.available_times ?? [];
    return (days.length === 0 || availableOn(days, h.hire_date)) &&
           (times.length === 0 || times.includes(h.hire_time));
  };

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl uppercase tracking-wide sm:text-4xl flex items-center gap-3">
            <Award className="h-8 w-8 text-referee" /> Arbitragem
          </h1>
          <p className="text-sm text-muted-foreground">
            Pedidos de contratação, jogos confirmados e súmulas para assinar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2 rounded-md border border-referee/30 bg-referee/5 px-3 py-2 sm:flex">
            <Bell className="h-4 w-4 text-referee animate-pulse" />
            <div className="leading-tight">
              <div className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Tempo real</div>
              <div className="text-xs font-semibold text-referee">Notificações ativas</div>
            </div>
          </div>
          {me && (
            <div className="hidden items-center gap-2 rounded-md border border-referee/30 bg-referee/5 px-3 py-2 sm:flex">
              <span className="text-lg">{me.avatar}</span>
              <div className="leading-tight">
                <div className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Atuando como</div>
                <div className="text-sm font-semibold text-referee">{me.name}</div>
              </div>
            </div>
          )}
          <Button asChild variant="outline" size="sm" className="border-referee/40 text-referee hover:bg-referee/10">
            <Link to="/arbitragem/editar"><Settings className="mr-1 h-4 w-4" /> Editar perfil</Link>
          </Button>
        </div>
      </div>

      <LocalReservationList role="referee" id={userId} />
      <Section
        title="Solicitações recebidas (tempo real)"
        count={dbPending.length}
        empty="Nenhuma solicitação direta no momento."
      >
        <div className="grid gap-3 md:grid-cols-2">
          {dbPending.map((h) => (
            <DbHireCard
              key={h.id}
              hire={h}
              compatible={isCompatible(h)}
              onAccept={() => updateHire(h.id, "confirmed")}
              onDecline={() => updateHire(h.id, "cancelled")}
            />
          ))}
        </div>
      </Section>


      <Section title="Partidas com arbitragem confirmada"
        count={dbHires.filter((hire) => hire.match_id && hire.status === "confirmed").length}
        empty="Nenhuma partida compartilhada confirmada.">
        <div className="grid gap-3 md:grid-cols-2">
          {dbHires.filter((hire) => hire.match_id && hire.status === "confirmed").map((hire) => (
            <Card key={hire.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <p>{hire.requester_name} · {new Date(hire.hire_date + "T12:00:00").toLocaleDateString("pt-BR")} · {hire.hire_time}</p>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm"><Link to="/partida/$id" params={{ id: hire.match_id! }}>Abrir partida</Link></Button>
                {hire.matches?.league_competition_id && <Button asChild size="sm">
                  <Link to="/sumula/$matchId" params={{ matchId: hire.match_id! }}>Abrir súmula</Link>
                </Button>}
              </div>
            </Card>
          ))}
        </div>
      </Section>

      <Section title="Pedidos pendentes" count={pending.length} empty="Nenhum pedido novo. Você está livre.">
        <div className="grid gap-3 md:grid-cols-2">
          {pending.map((c) => (
            <RequestCard
              key={c.id}
              challenge={c}
              onAccept={() => { acceptRefereeRequest(c.id); toast.success("Pedido aceito. Súmula gerada."); }}
              onDecline={() => { declineRefereeRequest(c.id); toast("Pedido recusado."); }}
            />
          ))}
        </div>
      </Section>

      <Section title="Jogos confirmados" count={accepted.length} empty="Nenhum jogo agendado.">
        <div className="grid gap-3 md:grid-cols-2">
          {accepted.map((c) => (
            <ConfirmedCard key={c.id} challenge={c} />
          ))}
        </div>
      </Section>

      <Section title="Súmulas para assinar" count={toSign.length} empty="Tudo em dia. Nenhuma súmula pendente.">
        <div className="grid gap-3 md:grid-cols-2">
          {toSign.map((m) => (
            <Card key={m.id} className="border-referee/30 bg-referee/5 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TeamBadge teamId={m.homeId} size="sm" />
                  <span className="font-mono text-xs">vs</span>
                  <TeamBadge teamId={m.awayId} size="sm" />
                </div>
                <Badge variant="outline" className="border-warning/40 text-warning">Aguarda súmula</Badge>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {new Date(m.date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
              </p>
              <Button asChild className="mt-3 w-full bg-gradient-referee text-referee-foreground shadow-glow-referee">
                <Link to="/sumula/$matchId" params={{ matchId: m.id }}>
                  <FileSignature className="mr-1.5 h-4 w-4" /> Lançar placar e assinar
                </Link>
              </Button>
            </Card>
          ))}
        </div>
      </Section>

      <Card className="border-border bg-card p-6">
        <div>
          <h2 className="font-display text-xl uppercase tracking-wide flex items-center gap-2">
            <Trophy className="h-5 w-5 text-referee" /> Conquistas de árbitro
          </h2>
          <p className="text-xs text-muted-foreground">
            {REFEREE_ACHIEVEMENTS.filter((a) => a.unlocked).length} de {REFEREE_ACHIEVEMENTS.length} desbloqueadas
          </p>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {REFEREE_ACHIEVEMENTS.map((a) => (
            <div
              key={a.id}
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3 transition",
                a.unlocked ? "border-referee/40 bg-referee/5" : "border-dashed border-border bg-surface/40 opacity-70",
              )}
            >
              <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xl", a.unlocked ? "bg-referee/15" : "bg-muted")}>
                {a.unlocked ? a.emoji : <Lock className="h-4 w-4 text-muted-foreground" />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-sm font-semibold">
                  {a.title}
                  {a.unlocked && <CheckCircle2 className="h-3.5 w-3.5 text-referee" />}
                </div>
                <div className="text-[11px] text-muted-foreground">{a.description}</div>
              </div>
            </div>
          ))}
        </div>
      </Card>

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

function RequestCard({ challenge, onAccept, onDecline }: { challenge: Challenge; onAccept: () => void; onDecline: () => void }) {
  const { fields } = useStore();
  const field = fields.find((f) => f.id === challenge.fieldId);
  const req = challenge.refereeRequest!;
  return (
    <Card className="border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TeamBadge teamId={challenge.fromTeamId} size="sm" />
          <span className="font-mono text-xs text-muted-foreground">vs</span>
          <TeamBadge teamId={challenge.toTeamId} size="sm" />
        </div>
        <Badge variant="outline" className="border-referee/40 text-referee">R$ {req.pricePerGame}</Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded border border-border bg-surface p-2">
          <div className="font-mono text-[9px] uppercase text-muted-foreground">Quando</div>
          <div>{new Date(challenge.date).toLocaleDateString("pt-BR")} · {challenge.time}</div>
        </div>
        <div className="rounded border border-border bg-surface p-2">
          <div className="font-mono text-[9px] uppercase text-muted-foreground">Local</div>
          <div className="truncate">{field?.name ?? "—"}</div>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={onDecline}>
          <X className="mr-1 h-4 w-4" /> Recusar
        </Button>
        <Button size="sm" className="flex-1 bg-gradient-referee text-referee-foreground shadow-glow-referee" onClick={onAccept}>
          <Check className="mr-1 h-4 w-4" /> Aceitar
        </Button>
      </div>
    </Card>
  );
}

function ConfirmedCard({ challenge }: { challenge: Challenge }) {
  const { fields } = useStore();
  const field = fields.find((f) => f.id === challenge.fieldId);
  const req = challenge.refereeRequest!;
  return (
    <Card className="border-success/30 bg-success/5 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TeamBadge teamId={challenge.fromTeamId} size="sm" />
          <span className="font-mono text-xs text-muted-foreground">vs</span>
          <TeamBadge teamId={challenge.toTeamId} size="sm" />
        </div>
        <Badge variant="outline" className="border-success/40 text-success">Confirmado</Badge>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {new Date(challenge.date).toLocaleDateString("pt-BR")} · {challenge.time} · {field?.name}
      </p>
      {req.matchId && (
        <Button asChild size="sm" variant="outline" className="mt-3 w-full border-referee/40 text-referee hover:bg-referee/10">
          <Link to="/sumula/$matchId" params={{ matchId: req.matchId }}>
            <FileSignature className="mr-1.5 h-4 w-4" /> Abrir súmula
          </Link>
        </Button>
      )}
    </Card>
  );
}

function DbHireCard({
  hire,
  compatible,
  onAccept,
  onDecline,
}: {
  hire: DbHire;
  compatible: boolean;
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
        <Button variant="outline" size="sm" className="flex-1" onClick={onDecline}>
          <X className="mr-1 h-4 w-4" /> Recusar
        </Button>
        <Button size="sm" className="flex-1 bg-gradient-referee text-referee-foreground shadow-glow-referee" onClick={onAccept}>
          <Check className="mr-1 h-4 w-4" /> Aceitar
        </Button>
      </div>}
    </Card>
  );
}

