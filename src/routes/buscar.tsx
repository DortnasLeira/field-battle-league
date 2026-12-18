import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, Users, User, MapPin, Star, Eye, Lock, Flag as Whistle, Calendar, Clock, DollarSign, Award, Lock as LockIcon, Swords } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { RefreshDataAction } from "@/components/RefreshDataAction";
import { FiltersPanel } from "@/components/FiltersPanel";
import type { Tables } from "@/integrations/supabase/types";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

type Referee = Tables<"referees">;
type Team = Pick<Tables<"teams">, "id" | "name" | "city" | "captain" | "founded" | "shield" | "preferred_days" | "preferred_times" | "rating" | "verified">;
import { supabase } from "@/integrations/supabase/client";
import { useAuth, frameClass, type UserProfile } from "@/lib/auth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { CityCombobox, normalizeCity } from "@/components/CityCombobox";

export const Route = createFileRoute("/buscar")({
  head: () => ({
    meta: [
      { title: "Buscar — PeladaPro" },
      { name: "description", content: "Procure times, jogadores e árbitros na sua região." },
    ],
  }),
  component: BuscarPage,
});

type Kind = "all" | "players" | "teams" | "referees";

function searchText(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

function matchesKeywords(query: string, ...values: (string | null | undefined)[]) {
  const searchable = searchText(values.filter(Boolean).join(" "));
  return query.split(/\s+/).every(word => searchable.includes(word));
}

function teamTags(team: Team) {
  return [...new Set([...(team.verified ? ["Time verificado"] : []), ...(team.preferred_days ?? []), ...(team.preferred_times ?? [])])];
}

function SearchTag({ value, onSelect }: { value: string; onSelect: (tag: string) => void }) {
  return <button type="button" aria-label={"Buscar tag " + value} onClick={() => onSelect(value)}
    className="rounded-full border border-border bg-surface px-2 py-1 text-xs font-semibold text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring">
    {value}
  </button>;
}

const ALL_POSITIONS = ["Goleiro", "Zagueiro", "Lateral", "Volante", "Meia", "Atacante"];
const ALL_LEVELS = ["Iniciante", "Intermediário", "Avançado"];

const DAY_IDS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const DAYS: { id: typeof DAY_IDS[number]; label: string }[] = [
  { id: "mon", label: "Seg" },
  { id: "tue", label: "Ter" },
  { id: "wed", label: "Qua" },
  { id: "thu", label: "Qui" },
  { id: "fri", label: "Sex" },
  { id: "sat", label: "Sáb" },
  { id: "sun", label: "Dom" },
];
// Mock teams use short PT labels in preferredDays; map id → label
const DAY_LABEL_PT: Record<string, string> = {
  mon: "Seg", tue: "Ter", wed: "Qua", thu: "Qui", fri: "Sex", sat: "Sáb", sun: "Dom",
};
const dayIdOfDate = (yyyymmdd: string) => DAY_IDS[new Date(`${yyyymmdd}T12:00:00`).getDay()];

type Period = "morning" | "afternoon" | "night";
const PERIODS: { id: Period; label: string; slots: string[] }[] = [
  { id: "morning",   label: "Manhã",  slots: ["08:00", "09:00", "10:00", "11:00"] },
  { id: "afternoon", label: "Tarde",  slots: ["13:00", "14:00", "15:00", "16:00"] },
  { id: "night",     label: "Noite",  slots: ["18:00", "19:00", "20:00", "21:00", "22:00", "23:00"] },
];

function BuscarPage() {
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [position, setPosition] = useState<string>("");
  const [level, setLevel] = useState<string>("");




  // Shared availability filters (apply to teams and referees)
  const [dayOfWeek, setDayOfWeek] = useState<typeof DAY_IDS[number] | "">("");
  const [period, setPeriod] = useState<Period | "">("");
  const [preferredTime, setPreferredTime] = useState<string>("");

  // Referee-only price/score
  const [refMaxPrice, setRefMaxPrice] = useState<string>("");
  const [refMinScore, setRefMinScore] = useState<string>("");

  const [teams, setTeams] = useState<Team[]>([]);
  const [referees, setReferees] = useState<Referee[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<number>();
  const refresh = () => {
    setLoading(true);
    setRetry((attempt) => attempt + 1);
  };
  const [opponent, setOpponent] = useState<Team | null>(null);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [players, setPlayers] = useState<UserProfile[]>([]);
  const [canRecruit, setCanRecruit] = useState(false);
  const { session, activeProfile } = useAuth();
  const navigate = useNavigate();
  const requireLogin = () => {
    toast.error("Faça login para ver o perfil.");
    navigate({ to: "/auth", search: { redirect: window.location.pathname } });
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    Promise.all([
      supabase.from("user_profiles").select("*").eq("type", "player"),
      supabase.from("teams").select("id,name,city,captain,founded,shield,preferred_days,preferred_times,rating,verified").order("name"),
      supabase.from("referees").select("*").eq("active", true).order("display_name"),
      session ? supabase.from("team_members").select("team_id").eq("user_id", session.user.id).limit(1) : { data: [] },
    ]).then(([players, teams, refs, staff]) => {
      if (!active) return;
      setPlayers((players.data ?? []) as UserProfile[]);
      setTeams(teams.data ?? []);
      setReferees(refs.data ?? []);
      setCanRecruit(!!staff.data?.length);
      const failed = Boolean(players.error || teams.error || refs.error);
      setLoadError(failed);
      setUpdatedAt(failed ? undefined : Date.now());
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      setLoadError(true);
      setUpdatedAt(undefined);
      setLoading(false);
    });
    return () => { active = false; };
  }, [session?.user.id, retry]);

  // Auto-geolocation: prefill city from active profile
  useEffect(() => {
    if (!city && activeProfile?.city) setCity(activeProfile.city);
  }, [activeProfile]);

  const q = searchText(query);
  const selectTag = (tag: string) => setQuery(tag);
  const cityKey = normalizeCity(city);

  const periodSlots = useMemo(
    () => (period ? PERIODS.find((p) => p.id === period)?.slots ?? [] : []),
    [period],
  );
  const availabilityActive = !!(dayOfWeek || period || preferredTime);

  const matchesTime = (times: string[] | undefined | null) => {
    if (!availabilityActive) return true;
    const list = times ?? [];
    if (preferredTime) return list.includes(preferredTime);
    if (period) return list.some((t) => periodSlots.includes(t));
    return true;
  };

  const rankByTime = (times: string[] | undefined | null): number => {
    const list = times ?? [];
    if (preferredTime && list.includes(preferredTime)) return 0;
    if (period && list.some((t) => periodSlots.includes(t))) return 1;
    return 2;
  };

  const filteredTeams = useMemo(() => {
    const list = teams.filter((t) => {
      if (!matchesKeywords(q, t.name, t.captain, t.city, ...teamTags(t))) return false;
      if (cityKey && !normalizeCity(t.city ?? "").includes(cityKey)) return false;
      if (dayOfWeek && !t.preferred_days?.some(d => d === dayOfWeek || d === DAY_LABEL_PT[dayOfWeek])) return false;
      if (!matchesTime(t.preferred_times)) return false;
      return true;
    });
    if (!availabilityActive) return list;
    return [...list].sort((a, b) => rankByTime(a.preferred_times) - rankByTime(b.preferred_times));
  }, [teams, q, cityKey, dayOfWeek, period, preferredTime]);

  const filteredPlayers = useMemo(() => {
    // Players don't expose availability — hide them when availability filters are on.
    if (availabilityActive) return [];
    return players.filter((p) => {
      if (!matchesKeywords(q, p.name, p.nickname, p.city, p.position, p.level)) return false;
      if (cityKey && !normalizeCity(p.city).includes(cityKey)) return false;
      if (position && p.position !== position) return false;
      if (level && p.level !== level) return false;
      return true;
    });
  }, [players, q, cityKey, position, level, availabilityActive]);

  const filteredReferees = useMemo(() => {
    const list = referees.filter((r) => {
      if (!matchesKeywords(q, r.display_name, r.city, ...(r.certifications ?? []))) return false;
      if (cityKey && !normalizeCity(r.city ?? "").includes(cityKey)) return false;
      if (refMaxPrice && r.price_per_game > Number(refMaxPrice)) return false;
      if (refMinScore && r.score < Number(refMinScore)) return false;
      if (dayOfWeek) {
        const hasDay = (r.available_days ?? []).some((d) => d === dayOfWeek || dayIdOfDate(d) === dayOfWeek);
        if (!hasDay) return false;
      }
      if (!matchesTime(r.available_times)) return false;
      return true;
    });
    if (!availabilityActive) return list;
    return [...list].sort((a, b) => {
      const byTime = rankByTime(a.available_times) - rankByTime(b.available_times);
      if (byTime !== 0) return byTime;
      return b.score - a.score;
    });
  }, [referees, q, cityKey, refMaxPrice, refMinScore, dayOfWeek, period, preferredTime]);


  const isReferees = kind === "referees";
  const sharedCount = [city, dayOfWeek, period, preferredTime].filter(Boolean).length;
  const filterCount = isReferees
    ? sharedCount + [refMaxPrice, refMinScore].filter(Boolean).length
    : sharedCount + [position, level].filter(Boolean).length;

  const clear = () => {
    setCity("");
    setPosition("");
    setLevel("");
    setRefMaxPrice("");
    setRefMinScore("");
    setDayOfWeek("");
    setPeriod("");
    setPreferredTime("");
  };


  const showTeams = kind === "all" || kind === "teams";
  const showPlayers = kind === "all" || kind === "players";
  const showReferees = kind === "all" || kind === "referees";

  const canHire = activeProfile?.type === "team" || activeProfile?.type === "field";

  const onHireClick = (r: Referee) => {
    if (!session) return requireLogin();
    if (!canHire) {
      toast.error("Apenas perfis TIME ou CAMPO podem contratar árbitros.");
      return;
    }
    navigate({ to: "/arbitro/$id", params: { id: r.referee_id } });
  };

  return (
    <div className="space-y-6">
      <header className="brand-page-heading">
        <Search aria-hidden="true" /><div className="flex-1"><h1 className="font-display text-3xl uppercase">Buscar na comunidade</h1><p className="text-sm text-muted-foreground">Encontre times, jogadores e árbitros.</p></div>
        {activeProfile?.type === "team" && <Button asChild><Link to="/vagas">Publicar vaga</Link></Button>}
      </header>

      <Card className="border-border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Busque por nome, cidade ou tag..."
              className="pl-9"
            />
          </div>
          <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)}>
            <TabsList className="grid grid-cols-2 sm:flex" aria-label="Tipos de cadastro">
              <TabsTrigger value="all">Tudo ({filteredPlayers.length + filteredTeams.length + filteredReferees.length})</TabsTrigger>
              <TabsTrigger value="players"><User className="mr-1 h-3.5 w-3.5" /> Jogadores ({filteredPlayers.length})</TabsTrigger>
              <TabsTrigger value="teams"><Users className="mr-1 h-3.5 w-3.5" /> Times ({filteredTeams.length})</TabsTrigger>
              <TabsTrigger value="referees"><Whistle className="mr-1 h-3.5 w-3.5" /> Árbitros ({filteredReferees.length})</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div className="mt-3">
          <RefreshDataAction busy={loading} updatedAt={updatedAt} onRefresh={refresh} />
        </div>
        <div className="mt-3">
          <FiltersPanel count={filterCount} onClear={clear}>
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    <MapPin className="mr-0.5 inline h-3 w-3" /> Cidade{" "}
                    {activeProfile?.city && city === activeProfile.city && (
                      <span className="text-primary">(auto)</span>
                    )}
                  </Label>
                  <div className="mt-1">
                    <CityCombobox value={city} onChange={setCity} placeholder="Sua cidade" />
                  </div>
                </div>

                {isReferees ? (
                  <>
                    <div>
                      <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        <DollarSign className="mr-0.5 inline h-3 w-3" /> Preço máx. por jogo
                      </Label>
                      <Input type="number" value={refMaxPrice} onChange={(e) => setRefMaxPrice(e.target.value)} placeholder="R$ 200" className="mt-1" />
                    </div>
                    <div>
                      <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        <Star className="mr-0.5 inline h-3 w-3" /> Score mínimo
                      </Label>
                      <select value={refMinScore} onChange={(e) => setRefMinScore(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm">
                        <option value="">Qualquer</option>
                        <option value="3">3.0+</option>
                        <option value="4">4.0+</option>
                        <option value="4.5">4.5+</option>
                        <option value="4.8">4.8+</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Posição</Label>
                      <select value={position} onChange={(e) => setPosition(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm">
                        <option value="">Todas</option>
                        {ALL_POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </div>
                    <div>
                      <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Nível</Label>
                      <select value={level} onChange={(e) => setLevel(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm">
                        <option value="">Todos</option>
                        {ALL_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                      </select>
                    </div>
                  </>
                )}
              </div>

              <div className="border-t border-border pt-3 space-y-3">
                <div className="flex items-center gap-2 text-xs font-display uppercase tracking-wider text-primary">
                  <Calendar className="h-3.5 w-3.5" /> Disponibilidade
                </div>

                <div>
                  <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Dia da semana
                  </Label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {DAYS.map((d) => {
                      const on = dayOfWeek === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setDayOfWeek(on ? "" : d.id)}
                          className={cn(
                            "rounded-md border px-3 py-1.5 font-mono text-xs uppercase tracking-wider transition",
                            on
                              ? "border-primary bg-primary/15 text-primary"
                              : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                          )}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    <Clock className="mr-0.5 inline h-3 w-3" /> Horário preferido
                  </Label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {PERIODS.map((p) => {
                      const on = period === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => { setPeriod(on ? "" : p.id); setPreferredTime(""); }}
                          className={cn(
                            "rounded-md border px-3 py-1.5 font-mono text-xs uppercase tracking-wider transition",
                            on
                              ? "border-primary bg-primary/15 text-primary"
                              : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                          )}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {period && (
                  <div>
                    <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Horário exato (opcional)
                    </Label>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {periodSlots.map((t) => {
                        const on = preferredTime === t;
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setPreferredTime(on ? "" : t)}
                            className={cn(
                              "rounded-md border px-2.5 py-1 font-mono text-xs transition",
                              on
                                ? "border-primary bg-primary/15 text-primary"
                                : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                            )}
                          >
                            {t}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </FiltersPanel>
        </div>
      </Card>

      {loading && <p role="status">Carregando cadastros…</p>}
      {loadError && <div role="alert">Falha ao carregar cadastros.</div>}
      {showPlayers && !loading && (
        <section>
          <SectionHeader icon={<User className="h-4 w-4" />} title="Jogadores" count={filteredPlayers.length} />
          {filteredPlayers.length === 0 ? (
            <EmptyState text="Nenhum jogador encontrado." />
          ) : (
            <div className="grid gap-3 sm:auto-rows-fr sm:grid-cols-2 lg:grid-cols-3">
              {filteredPlayers.map((p) => (
                <PlayerCard
                  key={p.id}
                  p={p}
                  onTag={selectTag}
                  onView={() => (session ? navigate({ to: "/jogador/$id", params: { id: p.id } }) : requireLogin())}
                  locked={!session}
                  canInvite={!!session && canRecruit && p.user_id !== session.user.id}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {showTeams && !loading && (
        <section>
          <SectionHeader icon={<Users className="h-4 w-4" />} title="Times" count={filteredTeams.length} />
          {filteredTeams.length === 0 ? (
            <EmptyState text="Nenhum time encontrado." />
          ) : (
            <div className="grid gap-3 sm:auto-rows-fr sm:grid-cols-2 lg:grid-cols-3">
              {filteredTeams.map((t) => {
                return (
                  <Card key={t.id} className="flex flex-col gap-3 border-border bg-card p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface-elevated text-xl ring-1 ring-border">
                        <span>{t.shield || "⚽"}</span>
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        {/* Linha 1: nome */}
                        <div className="font-display text-base uppercase tracking-wide break-words">{t.name}</div>
                        {/* Linha 2: cidade · aproveitamento · desde */}
                        <div className="flex flex-wrap items-center gap-x-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                          <span className="inline-flex items-center gap-0.5"><MapPin className="h-3 w-3" /> {t.city}</span>
                          {t.founded && <span>Desde {t.founded}</span>}
                        </div>
                        {/* Linha 3: nota · campo preferido */}
                        <div className="flex flex-wrap items-center gap-x-1.5 text-xs">
                          {typeof t.rating === "number" && (
                            <span className="inline-flex items-center gap-0.5 text-primary">
                              <Star className="h-3 w-3 fill-current" /> {t.rating.toFixed(1)}
                            </span>
                          )}

                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">{teamTags(t).map(tag => <SearchTag key={tag} value={tag} onSelect={selectTag} />)}</div>
                    <div className="mt-auto grid grid-cols-2 gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => (session ? navigate({ to: "/time/$id", params: { id: t.id } }) : requireLogin())}
                        title={!session ? "Faça login para ver o perfil" : "Ver perfil"}
                      >
                        {session ? <Eye className="mr-1 h-3.5 w-3.5" /> : <Lock className="mr-1 h-3.5 w-3.5" />}
                        Perfil
                      </Button>
                      <Button
                        size="sm"
                        className="bg-gradient-primary text-primary-foreground"
                        onClick={async () => {
                          if (!session) return requireLogin();
                          const { data, error } = await supabase.from("team_members").select("team_id").eq("user_id", session.user.id);
                          if (error) return toast.error("Falha ao carregar seus times.");
                          const ids = (data ?? []).map(m => m.team_id).filter(id => id !== t.id);
                          if (!ids.length) return toast.error("Você precisa participar de outro time para desafiar este adversário.");
                          setMemberIds(ids);
                          setOpponent(t);

                        }}
                        title="Desafiar este time"
                      >
                        <Swords className="mr-1 h-3.5 w-3.5" /> Desafiar
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {showReferees && !loading && (
        <section>
          <SectionHeader icon={<Whistle className="h-4 w-4" />} title="Árbitros" count={filteredReferees.length} />
          {filteredReferees.length === 0 ? (
            <EmptyState text="Nenhum árbitro encontrado com esses filtros." />
          ) : (
            <div className="grid gap-3 sm:auto-rows-fr sm:grid-cols-2 lg:grid-cols-3">
              {filteredReferees.map((r) => (
                <RefereeCard
                  key={r.referee_id}
                  r={r}
                  onTag={selectTag}
                  canHire={!!canHire}
                  authed={!!session}
                  onHire={() => onHireClick(r)}
                  onView={() => navigate({ to: "/arbitro/$id", params: { id: r.referee_id } })}
                />
              ))}
            </div>
          )}
        </section>
      )}

      <Dialog open={!!opponent} onOpenChange={open => { if (!open && !sending) setOpponent(null); }}>
        <DialogContent><DialogHeader><DialogTitle>Desafiar {opponent?.name}</DialogTitle><DialogDescription>Escolha seu time e proponha um confronto.</DialogDescription></DialogHeader>
          <form className="grid gap-3" onSubmit={async event => {
            event.preventDefault();
            if (!opponent || sending) return;
            const form = new FormData(event.currentTarget);
            setSending(true);
            const { error } = await supabase.from("challenges").insert({
              created_by_team_id: String(form.get("team")), opponent_team_id: opponent.id,
              title: "Desafio contra " + opponent.name, visibility: "private", status: "pending",
              scheduled_at: new Date(String(form.get("date"))).toISOString(), location: String(form.get("location")).trim(),
              description: String(form.get("message")).trim() || null,
            });
            setSending(false);
            if (error) return toast.error("Falha ao enviar o desafio.");
            toast.success("Desafio enviado ao time."); setOpponent(null);
          }}>
            <label>Seu time<select name="team" required className="block w-full rounded-md border bg-background p-2">{teams.filter(t => memberIds.includes(t.id)).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
            <label>Data e hora<Input type="datetime-local" name="date" required /></label>
            <label>Campo ou local<Input name="location" required /></label>
            <label>Mensagem (opcional)<Input name="message" /></label>
            <Button disabled={sending}>{sending ? "Enviando…" : "Enviar desafio"}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}


function PlayerCard({ p, onView, locked, onTag, canInvite }: { p: UserProfile; onView: () => void; locked: boolean; onTag: (tag: string) => void; canInvite: boolean }) {
  const initials = (p.name || "?").split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  return (
    <Card className="flex items-center gap-3 border-border bg-card p-4">
      <div
        className={cn("flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl text-xl", frameClass(p.frame))}
        style={{ background: p.color + "22", color: p.color }}
      >
        {p.photo_url ? (
          <img src={p.photo_url} alt={p.name} className="h-full w-full object-cover" />
        ) : (
          <span className="font-display">{initials || p.avatar || "⚽"}</span>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-display text-base uppercase tracking-wide break-words">{p.name}</div>
        {p.nickname && <div className="text-xs text-muted-foreground break-words">"{p.nickname}"</div>}
        <div className="mt-1 flex flex-wrap gap-1">
          {p.position && <SearchTag value={p.position} onSelect={onTag} />}
          {p.level && <SearchTag value={p.level} onSelect={onTag} />}
        </div>
        {p.city && (
          <div className="mt-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            <MapPin className="mr-0.5 inline h-3 w-3" /> {p.city}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-2">
        <Button size="sm" variant="outline" onClick={onView} title={locked ? "Faça login para ver o perfil" : "Ver perfil"}>
          {locked ? <Lock className="mr-1 h-3.5 w-3.5" /> : <Eye className="mr-1 h-3.5 w-3.5" />}
          Perfil
        </Button>
        {canInvite && <Button asChild size="sm"><Link to="/vagas" search={{ convite: p.id }}>Convidar</Link></Button>}
      </div>
    </Card>
  );
}

function RefereeCard({ r, canHire, authed, onHire, onView, onTag }: { r: Referee; onTag: (tag: string) => void; canHire: boolean; authed: boolean; onHire: () => void; onView: () => void }) {
  return (
    <Card className="flex flex-col gap-3 border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-2xl">
          ⚑
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="font-display text-base uppercase tracking-wide break-words">{r.display_name}</div>
            {r.certifications.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {r.certifications.map((c) => (
                  <SearchTag key={c} value={c} onSelect={onTag} />
                ))}
              </div>
            )}
          </div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground break-words">
            <MapPin className="mr-0.5 inline h-3 w-3" /> {r.city} · {r.experience_years}a exp.
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-0.5 text-primary">
              <Star className="h-3 w-3 fill-current" /> {r.score.toFixed(1)}
              <span className="text-muted-foreground">({r.reviews_count})</span>
            </span>
            <span className="inline-flex items-center gap-0.5 font-mono text-[11px]">
              <DollarSign className="h-3 w-3" />R$ {r.price_per_game}/jogo
            </span>
          </div>
        </div>

      </div>
      <div className="mt-auto grid grid-cols-2 gap-2">
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          onClick={onView}
        >
          <Eye className="mr-1 h-3.5 w-3.5" /> Perfil
        </Button>
        <Button
          size="sm"
          className="flex-1"
          disabled={authed && !canHire}
          onClick={onHire}
          title={!authed ? "Faça login" : !canHire ? "Apenas perfis TIME ou CAMPO podem contratar" : "Solicitar contratação"}
        >
          {!canHire && authed ? <LockIcon className="mr-1 h-3.5 w-3.5" /> : <Whistle className="mr-1 h-3.5 w-3.5" />}
          Contratar
        </Button>
      </div>
      {authed && !canHire && (
        <p className="text-[10px] text-muted-foreground">
          Troque para um perfil de <strong>Time</strong> ou <strong>Campo</strong> para contratar.
        </p>
      )}
    </Card>
  );
}

function SectionHeader({ icon, title, count }: { icon: React.ReactNode; title: string; count: number }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      {icon}
      <h2 className="font-display text-lg uppercase tracking-wide">{title}</h2>
      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">({count})</span>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <Card className="border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
      {text}
    </Card>
  );
}
