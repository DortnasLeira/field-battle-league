import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Swords, Inbox, Send, Flame, Plus } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { TeamBadge } from "@/components/TeamBadge";
import { useAuth } from "@/lib/auth";
import { FiltersPanel } from "@/components/FiltersPanel";
import { CityCombobox } from "@/components/CityCombobox";
import type { Challenge } from "@/lib/mockData";
import type { Tables } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";


const DOW_IDS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
type Dow = typeof DOW_IDS[number];
function nextDateForDow(dow: Dow): string {
  const today = new Date();
  const target = DOW_IDS.indexOf(dow);
  const diff = (target - today.getDay() + 7) % 7 || 7;
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diff);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const Route = createFileRoute("/desafios")({
  validateSearch: (s: Record<string, unknown>): { opponent?: string | undefined; dow?: Dow | undefined; time?: string | undefined } => ({
    opponent: typeof s.opponent === "string" ? s.opponent : undefined,
    dow: typeof s.dow === "string" && (DOW_IDS as readonly string[]).includes(s.dow) ? (s.dow as Dow) : undefined,
    time: typeof s.time === "string" && /^\d{2}:\d{2}$/.test(s.time) ? s.time : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Batalhas — PeladaPro" },
      { name: "description", content: "Desafios entre times: enviados, recebidos e aceitos." },
    ],
  }),
  component: DesafiosPage,
});


function DesafiosPage() {
  const [rows, setRows] = useState<Tables<"challenges">[]>([]);
  const [teams, setTeams] = useState<{id:string;name:string}[]>([]);
  const [myTeams, setMyTeams] = useState<string[]>([]);
  const [fields, setFields] = useState<{id:string;name:string}[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sending, setSending] = useState(false);
  const { session, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [fStatus, setFStatus] = useState<string>("all");
  const [fDate, setFDate] = useState("");
  const [fTimeFrom, setFTimeFrom] = useState("");
  const [fTimeTo, setFTimeTo] = useState("");
  const [tab, setTab] = useState<string>("received");
  const [createOpen, setCreateOpen] = useState(false);
  const [opponentId, setOpponentId] = useState<string | undefined>(search.opponent);
  const userId = session?.user.id;
  const currentTeamId = myTeams[0] ?? "";
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    async function refresh() {
      const [members, directory, venues, challenges] = await Promise.all([
        supabase.from("team_members").select("team_id").eq("user_id", userId!).abortSignal(controller.signal),
        supabase.from("teams").select("id,name").order("name").abortSignal(controller.signal),
        supabase.from("venues").select("id,name").order("name").abortSignal(controller.signal),
        supabase.from("challenges").select("*").order("created_at",{ascending:false}).abortSignal(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (members.error || directory.error || venues.error || challenges.error) setLoadError("Falha ao carregar as batalhas.");
      else {
        setMyTeams(members.data.map(row=>row.team_id));
        setTeams(directory.data);
        setFields(venues.data);
        setRows(challenges.data);
        setLoadError("");
      }
      setLoading(false);
    }
    void refresh();
    const timer = window.setInterval(refresh, 3500);
    return () => {controller.abort(); window.clearInterval(timer);};
  }, [userId]);
  const localClock = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"});
  const challenges = rows.flatMap(row => {
    if (!row.opponent_team_id || !row.scheduled_at || !["pending","accepted","declined"].includes(row.status)) return [];
    const [date,time] = localClock.format(new Date(row.scheduled_at)).split(" ");
    return [{id:row.id,fromTeamId:row.created_by_team_id,toTeamId:row.opponent_team_id,fieldId:"",date,time,
      location:row.location,message:row.description ?? "",status:row.status as Challenge["status"]}];
  });
  async function respond(id: string, accept: boolean) {
    const {error} = await supabase.rpc("respond_team_challenge",{_id:id,_accept:accept});
    if (error) return toast.error(error.message);
    setRows(current=>current.map(row=>row.id===id?{...row,status:accept?"accepted":"declined"}:row));
    toast.success(accept?"Desafio aceito.":"Desafio recusado.");
  }

  // Reage à navegação vinda de /buscar com ?opponent=...
  useEffect(() => {
    if (!search.opponent || authLoading || (session && loading)) return;
    if (!session) {
      toast.error("Faça login para criar um desafio.");
      navigate({ to: "/auth", search: { redirect: "/desafios" } });
      return;
    }
    if (!myTeams.length) {
      toast.error("Você precisa fazer parte da gestão de um time para criar desafios.");
      // limpa o param para evitar reabrir
      navigate({ to: "/desafios", search: {}, replace: true });
      return;
    }
    setOpponentId(search.opponent);
    setCreateOpen(true);
  }, [search.opponent, session, authLoading, loading, myTeams.length, navigate]);

  const apply = (c: Challenge) => {
    if (fStatus !== "all" && c.status !== fStatus) return false;
    if (fDate && c.date !== fDate) return false;
    if (fTimeFrom && c.time < fTimeFrom) return false;
    if (fTimeTo && c.time > fTimeTo) return false;
    return true;
  };

  const received = challenges.filter((c) => myTeams.includes(c.toTeamId)).filter(apply);
  const pendingReceived = received.filter(item=>item.status==="pending").length;
  const sent = challenges.filter((c) => myTeams.includes(c.fromTeamId)).filter(apply);
  const accepted = challenges.filter((c) =>
    (myTeams.includes(c.fromTeamId) || myTeams.includes(c.toTeamId)) && c.status === "accepted",
  ).filter(apply);

  const handleCreate = async (payload: { fromTeamId: string; toTeamId: string; fieldId: string; date: string; time: string; message: string }) => {
    if (!myTeams.length) {
      toast.error("Você precisa fazer parte da gestão de um time para criar desafios.");
      return;
    }
    if (!payload.toTeamId || !payload.fieldId || !payload.date || !payload.time) {
      toast.error("Preencha campo, data e horário.");
      return;
    }
    if (sending) return;
    setSending(true);
    const scheduled = new Date(payload.date + "T" + payload.time + ":00-03:00");
    if (!Number.isFinite(scheduled.getTime()) || scheduled.getTime() <= Date.now()) {
      setSending(false);
      return toast.error("Escolha uma data e horário futuros.");
    }
    const {data,error} = await supabase.from("challenges").insert({
      created_by_team_id:payload.fromTeamId,opponent_team_id:payload.toTeamId,
      title:"Desafio contra " + (teams.find(t=>t.id===payload.toTeamId)?.name ?? "time adversário"),
      description:payload.message.trim(),location:fields.find(f=>f.id===payload.fieldId)?.name ?? null,
      scheduled_at:scheduled.toISOString(),status:"pending",visibility:"private",
    }).select().single();
    setSending(false);
    if(error) return toast.error(error.message);
    setRows(current=>[data,...current.filter(row=>row.id!==data.id)]);
    toast.success("Desafio enviado!");
    setCreateOpen(false);
    setTab("sent");
    navigate({ to: "/desafios", search: {}, replace: true });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl uppercase tracking-wide sm:text-4xl flex items-center gap-3">
            <Swords className="h-8 w-8 text-primary" /> Batalhas
          </h1>
          <p className="text-sm text-muted-foreground">Desafios pendentes, lançados e confrontos confirmados.</p>
        </div>
        <Button
          className="bg-gradient-primary text-primary-foreground shadow-glow"
          onClick={() => {
            if (!session) {
              toast.error("Faça login para criar um desafio.");
              navigate({ to: "/auth", search: { redirect: "/desafios" } });
              return;
            }
            if (!myTeams.length) {
              toast.error("Você precisa fazer parte da gestão de um time para criar desafios.");
              return;
            }
            setOpponentId(undefined);
            setCreateOpen(true);
          }}
        >
          <Plus className="mr-1.5 h-4 w-4" /> Novo desafio
        </Button>
      </div>

      {loading && <p role="status">Carregando batalhas…</p>}
      {loadError && <p role="alert">{loadError}</p>}
      <FiltersPanel
        count={[fStatus !== "all", fDate, fTimeFrom, fTimeTo].filter(Boolean).length}
        onClear={() => { setFStatus("all"); setFDate(""); setFTimeFrom(""); setFTimeTo(""); }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select value={fStatus} onValueChange={setFStatus}>
            <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos status</SelectItem>
              <SelectItem value="pending">Pendente</SelectItem>
              <SelectItem value="accepted">Aceito</SelectItem>
              <SelectItem value="declined">Recusado</SelectItem>
            </SelectContent>
          </Select>
          <Input type="date" value={fDate} onChange={(e) => setFDate(e.target.value)} title="Data" />
          <Input type="time" value={fTimeFrom} onChange={(e) => setFTimeFrom(e.target.value)} title="Horário a partir de" />
          <Input type="time" value={fTimeTo} onChange={(e) => setFTimeTo(e.target.value)} title="Horário até" />
        </div>
      </FiltersPanel>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="bg-surface" aria-label="Situação dos desafios">
          <TabsTrigger disabled={loading} value="received" className="data-[state=active]:bg-accent data-[state=active]:text-accent-foreground data-[state=active]:shadow-glow">
            <Inbox className="mr-2 h-4 w-4" /> Recebidos
            {pendingReceived > 0 && <span className="ml-2 rounded-full border border-current px-1.5 text-[10px] font-bold">{pendingReceived}</span>}
          </TabsTrigger>
          <TabsTrigger disabled={loading} value="sent" className="data-[state=active]:bg-accent data-[state=active]:text-accent-foreground data-[state=active]:shadow-glow">
            <Send className="mr-2 h-4 w-4" /> Enviados
          </TabsTrigger>
          <TabsTrigger disabled={loading} value="accepted" className="data-[state=active]:bg-accent data-[state=active]:text-accent-foreground data-[state=active]:shadow-glow">
            <Flame className="mr-2 h-4 w-4" /> Confirmados
          </TabsTrigger>
        </TabsList>

        <TabsContent value="received" className="mt-6">
          <ChallengeGrid teams={teams} myTeams={myTeams} onRespond={respond} items={received} mode="received" empty="Nenhum desafio recebido. Sua defesa está limpa." />
        </TabsContent>
        <TabsContent value="sent" className="mt-6">
          <ChallengeGrid teams={teams} myTeams={myTeams} onRespond={respond} items={sent} mode="sent" empty="Você ainda não desafiou ninguém. Vá pra Buscar Campo e provoque." />
        </TabsContent>
        <TabsContent value="accepted" className="mt-6">
          <ChallengeGrid teams={teams} myTeams={myTeams} onRespond={respond} items={accepted} mode="accepted" empty="Sem batalhas marcadas no momento." />
      </TabsContent>
      </Tabs>

      <CreateChallengeDialog

        open={createOpen}
        onOpenChange={(v) => {
          setCreateOpen(v);
          if (!v && search.opponent) navigate({ to: "/desafios", search: {}, replace: true });
        }}
        teams={teams}
        fields={fields}
        currentTeamId={currentTeamId}
        myTeams={myTeams}
        sending={sending}
        lockedOpponentId={opponentId}
        initialDate={search.dow ? nextDateForDow(search.dow) : ""}
        initialTime={search.time ?? "20:00"}
        canCreate={myTeams.length > 0}
        onSubmit={handleCreate}
      />

    </div>
  );
}

function CreateChallengeDialog({
  open,
  onOpenChange,
  teams,
  fields,
  currentTeamId,
  myTeams,
  sending,
  lockedOpponentId,
  initialDate,
  initialTime,
  canCreate,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  teams: { id: string; name: string }[];
  fields: { id: string; name: string }[];
  currentTeamId: string;
  myTeams: string[];
  sending: boolean;
  lockedOpponentId?: string;
  initialDate?: string;
  initialTime?: string;
  canCreate: boolean;
  onSubmit: (p: { fromTeamId: string; toTeamId: string; fieldId: string; date: string; time: string; message: string }) => void;
}) {
  const [fromTeamId,setFromTeamId] = useState(currentTeamId);
  const [toTeamId, setToTeamId] = useState<string>(lockedOpponentId ?? "");
  const [fieldId, setFieldId] = useState<string>(fields[0]?.id ?? "");
  const [date, setDate] = useState<string>(initialDate ?? "");
  const [time, setTime] = useState<string>(initialTime ?? "20:00");
  const [message, setMessage] = useState<string>("");

  useEffect(() => {
    if (open) {
      setFromTeamId(myTeams.find(id=>id!==lockedOpponentId) ?? currentTeamId);
      setToTeamId(lockedOpponentId ?? "");
      setFieldId(fields[0]?.id ?? "");
      setDate(initialDate ?? "");
      setTime(initialTime ?? "20:00");
      setMessage("");
    }
  }, [open, lockedOpponentId, currentTeamId, initialDate, initialTime]);


  const opponent = teams.find((t) => t.id === toTeamId);
  const opponentOptions = teams.filter((t) => t.id !== fromTeamId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display uppercase tracking-wide flex items-center gap-2">
            <Swords className="h-5 w-5 text-primary" /> Novo desafio
          </DialogTitle>
          <DialogDescription>
            {lockedOpponentId && opponent
              ? <>Você vai desafiar <strong>{opponent.name}</strong>.</>
              : "Escolha o adversário e marque o confronto."}
          </DialogDescription>
        </DialogHeader>

        {!canCreate ? (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            Sua conta precisa fazer parte da gestão de um time para criar desafios.
          </div>
        ) : (
          <div className="space-y-3">
            <label className="grid gap-1">Seu time
              <select value={fromTeamId} onChange={e=>{setFromTeamId(e.target.value); if (toTeamId === e.target.value) setToTeamId("");}} className="rounded border p-2">
                {teams.filter(t=>myTeams.includes(t.id) && t.id!==lockedOpponentId).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <div>
              <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Adversário</Label>
              {lockedOpponentId ? (
                <div className="mt-1 rounded-md border border-primary/40 bg-primary/5 p-2.5">
                  {opponent?.name ?? "Time adversário"}
                </div>
              ) : (
                <Select value={toTeamId} onValueChange={setToTeamId}>
                  <SelectTrigger><SelectValue placeholder="Escolha um time" /></SelectTrigger>
                  <SelectContent>
                    {opponentOptions.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div>
              <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Campo</Label>
              <Select value={fieldId} onValueChange={setFieldId}>
                <SelectTrigger><SelectValue placeholder="Escolha um campo" /></SelectTrigger>
                <SelectContent>
                  {fields.map((f) => (
                    <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Data</Label>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div>
                <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Horário</Label>
                <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </div>
            </div>

            <div>
              <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Mensagem (opcional)</Label>
              <Textarea
                placeholder="Bora pra cima!"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={2}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            className="bg-gradient-primary text-primary-foreground shadow-glow"
            disabled={sending || !fromTeamId || fromTeamId === toTeamId || !canCreate}
            onClick={() => onSubmit({ fromTeamId, toTeamId, fieldId, date, time, message })}
          >
            Enviar desafio
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChallengeGrid({items, mode, empty, teams, myTeams, onRespond}: {
  items: (Challenge & {location:string|null})[]; mode:"received"|"sent"|"accepted"; empty:string;
  teams:{id:string;name:string}[]; myTeams:string[]; onRespond:(id:string,accept:boolean)=>void;
}) {
  if (!items.length) return <Card className="p-8 text-center text-muted-foreground">{empty}</Card>;
  return <div className="grid gap-4 md:grid-cols-2">
    {items.map(challenge => {
      const received = myTeams.includes(challenge.toTeamId);
      const other = teams.find(t=>t.id === (received ? challenge.fromTeamId : challenge.toTeamId));
      return <Card key={challenge.id} className="space-y-2 p-5">
        <h2 className="font-display text-xl">{other?.name ?? "Time adversário"}</h2>
        <p>{challenge.date?.split("-").reverse().join("/")} · {challenge.time} · {challenge.location || "Local a combinar"}</p>
        {challenge.message && <p>{challenge.message}</p>}
        <Badge variant="outline">{challenge.status==="pending"?"Pendente":challenge.status==="accepted"?"Confirmado":"Recusado"}</Badge>
        {challenge.status === "accepted" && <div><Button asChild size="sm" variant="outline">
          <Link to="/partida/$id" params={{ id: challenge.id }}>Abrir partida</Link>
        </Button></div>}
        {mode==="received" && challenge.status==="pending" && <div className="flex gap-2">
          <Button onClick={()=>onRespond(challenge.id,true)}>Aceitar</Button>
          <Button variant="outline" onClick={()=>onRespond(challenge.id,false)}>Recusar</Button>
        </div>}
      </Card>;
    })}
  </div>;
}

