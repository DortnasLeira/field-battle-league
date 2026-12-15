import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Award, Calendar, MapPin, Pencil, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProfileEditor } from "@/components/ProfileEditor";
import { RefereeProfileEditor } from "@/components/RefereeProfileEditor";
import type { UserProfile } from "@/lib/auth";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { toast } from "sonner";

const tierLabel = { bronze: "Bronze", silver: "Prata", gold: "Ouro" };
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function RefereeDashboard({ profile, startEditing }: { profile: UserProfile; startEditing: boolean }) {
  const { updateProfile } = useAuth();
  const [referee, setReferee] = useState<Tables<"referees"> | null>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [editor, setEditor] = useState<"professional" | "media" | null>(startEditing ? "professional" : null);

  useEffect(() => {
    if (startEditing) setEditor("professional");
  }, [startEditing]);

  useEffect(() => {
    const controller = new AbortController();
    void supabase.from("referees").select("*").eq("referee_id", profile.user_id)
      .abortSignal(controller.signal).maybeSingle().then(({ data, error }) => {
        if (controller.signal.aborted) return;
        setFailed(!!error);
        if (!error) setReferee(data);
      });
    return () => controller.abort();
  }, [profile.user_id, retry]);

  const city = referee?.city ?? profile.city;
  const certifications = referee?.certifications ?? [];
  return (
    <div className="space-y-4">
      <Card className="overflow-hidden border-border bg-card">
        {profile.cover_url && <img alt="" src={profile.cover_url} className="h-36 w-full object-cover sm:h-52" />}
        <div className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-referee/15 text-3xl text-referee">
            {profile.photo_url ? <img alt="" src={profile.photo_url} className="h-full w-full object-cover" /> : <Award className="h-9 w-9" />}
          </div>
          <div className="min-w-0 grow">
            <p className="text-xs font-semibold uppercase tracking-wide text-referee">Árbitro</p>
            <h1 className="break-words text-2xl sm:text-4xl">{referee?.display_name ?? profile.name}</h1>
            {city && <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="h-4 w-4 shrink-0" />{city}</p>}
            {referee && <p className="mt-1 text-sm text-muted-foreground">
              {tierLabel[referee.tier]} · {referee.experience_years} anos de experiência · {referee.price_per_game > 0 ? currency.format(referee.price_per_game) + " por jogo" : "Preço a combinar"}
            </p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setEditor(editor === "professional" ? null : "professional")} aria-expanded={editor === "professional"} className="bg-referee text-referee-foreground hover:bg-referee/90">
              <Pencil className="mr-1.5 h-4 w-4" /> Editar perfil
            </Button>
            <Button asChild variant="outline"><Link to="/arbitragem"><Calendar className="mr-1.5 h-4 w-4" /> Arbitragem</Link></Button>
          </div>
        </div>
      </Card>

      {failed ? <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
        <p role="alert">Não foi possível carregar os dados de arbitragem.</p>
        <Button variant="outline" onClick={() => setRetry((attempt) => attempt + 1)}>Tentar novamente</Button>
      </Card> : editor === "professional" && (referee === undefined
        ? <p role="status">Carregando dados profissionais…</p>
        : <RefereeProfileEditor profile={profile} referee={referee} onSaved={(saved) => { setReferee(saved); setEditor(null); }} onCancel={() => setEditor(null)} />)}

      {!editor && <Card className="space-y-3 p-5">
        <h2 className="text-xl">Dados profissionais</h2>
        {referee ? <>
          <p className="text-sm font-semibold text-referee">{referee.active ? "Disponível para novos pedidos" : "Indisponível para novos pedidos"}</p>
          <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{referee.bio || "Nenhuma descrição adicionada."}</p>
          <div className="flex flex-wrap gap-2">
            {certifications.map((name) => <span key={name} className="break-all rounded-md bg-referee/10 px-2 py-1 text-xs text-referee">{name}</span>)}
          </div>
          {referee.reviews_count > 0 && <p className="flex items-center gap-2 text-sm"><Star className="h-4 w-4 text-referee" /> {referee.score.toFixed(1)} · {referee.reviews_count} avaliações</p>}
        </> : !failed && <p className="text-sm text-muted-foreground">{referee === undefined ? "Carregando dados profissionais…" : "Complete seus dados para receber solicitações."}</p>}
        <Button variant="outline" onClick={() => setEditor("media")}>Editar fotos</Button>
      </Card>}

      {editor === "media" && <ProfileEditor mediaOnly profile={profile} onCancel={() => setEditor(null)} onSave={async (patch) => {
        await updateProfile(profile.id, patch);
        toast.success("Fotos atualizadas.");
        setEditor(null);
      }} />}
    </div>
  );
}
