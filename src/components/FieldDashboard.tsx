import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  MapPin,
  Phone,
  Edit,
  Share2,
  Lock,
  CheckCircle2,
  DollarSign,
  Clock,
  Sparkles,
  Trophy,
  Inbox,
  Calendar,
  Settings,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { frameClass, useAuth, type UserProfile } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { computeFieldAchievements, type FieldStats } from "@/lib/fieldAchievements";
import { toast } from "sonner";

import type { Tables } from "@/integrations/supabase/types";
import { ProfileEditor } from "@/components/ProfileEditor";
import { VenueProfileEditor } from "@/components/VenueProfileEditor";

type Venue = Tables<"venues"> & { verified?: boolean | null };
type SubField = {
  id: string;
  name: string;
  field_type: string;
  price_per_hour: number;
  available_days: string[];
  available_times: string[];
  pricing_rules: unknown[];
  photo_url: string | null;
  active: boolean;
};

const TYPE_LABEL: Record<string, string> = {
  society: "Society",
  areia: "Areia",
  sintetico: "Sintético",
  salao: "Salão",
};

export function FieldDashboard({ profile, startEditing }: { profile: UserProfile; startEditing: boolean }) {
  const { updateProfile } = useAuth();
  const editButton = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState(startEditing);

  useEffect(() => {
    if (startEditing) setEditing(true);
  }, [startEditing]);

  const [venue, setVenue] = useState<Venue | null>(null);
  const [subFields, setSubFields] = useState<SubField[]>([]);
  const [bookingsTotal, setBookingsTotal] = useState(0);
  const [bookingsPending, setBookingsPending] = useState(0);
  const [bookingsConfirmed, setBookingsConfirmed] = useState(0);
  const [saturdayConfirmed, setSaturdayConfirmed] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancel = false;
    (async () => {
      const { data: vs } = await supabase
        .from("venues")
        .select("*")
        .eq("owner_user_id", profile.user_id)
        .order("created_at")
        .limit(1);
      const v = vs?.[0] ?? null;
      if (cancel) return;
      setVenue(v);
      if (v) {
        const { data: sfs } = await supabase
          .from("sub_fields" as never)
          .select("*")
          .eq("venue_id", v.id)
          .order("created_at");
        if (cancel) return;
        const list = (sfs as SubField[] | null) ?? [];
        setSubFields(list);

        const ids = list.map((s) => s.id);
        if (ids.length) {
          const { data: bks } = await supabase
            .from("bookings" as never)
            .select("id,status,scheduled_at")
            .in("sub_field_id", ids);
          const arr =
            (bks as { id: string; status: string; scheduled_at: string }[] | null) ?? [];
          if (cancel) return;
          setBookingsTotal(arr.length);
          setBookingsPending(arr.filter((b) => b.status === "pending").length);
          const confirmed = arr.filter((b) => b.status === "confirmed");
          setBookingsConfirmed(confirmed.length);
          setSaturdayConfirmed(
            confirmed.filter((b) => new Date(b.scheduled_at).getDay() === 6).length,
          );
        }
      }
      setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, [profile.user_id]);

  const cheapest = useMemo(() => {
    const prices = subFields.map((s) => Number(s.price_per_hour) || 0).filter((p) => p > 0);
    return prices.length ? Math.min(...prices) : 0;
  }, [subFields]);

  const stats: FieldStats = useMemo(() => {
    const days = new Set<string>();
    let saturdaySlots = 0;
    for (const sf of subFields) {
      for (const d of sf.available_days ?? []) days.add(d);
      if ((sf.available_days ?? []).includes("sat")) {
        saturdaySlots += (sf.available_times ?? []).length;
      }
    }
    return {
      fieldsCount: subFields.length,
      bookingsConfirmed,
      hasPricingRule: subFields.some(
        (s) => Array.isArray(s.pricing_rules) && s.pricing_rules.length > 0,
      ),
      daysCovered: days,
      saturdaySlotsTotal: saturdaySlots,
      saturdayBookingsConfirmed: saturdayConfirmed,
      verified: !!venue?.verified,
      hasFiveStarReview: false,
    };
  }, [subFields, bookingsConfirmed, saturdayConfirmed, venue]);

  const achievements = useMemo(() => computeFieldAchievements(stats), [stats]);
  const unlocked = achievements.filter((a) => a.unlocked).length;
  const total = achievements.length;

  useEffect(() => {
    if (editing) editor.current?.focus();
  }, [editing]);

  const closeEditor = () => {
    setEditing(false);
    editButton.current?.focus();
  };

  const share = async () => {
    if (!venue) return;
    const url = new URL("/complexo/" + encodeURIComponent(venue.id), window.location.origin).href;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${venue?.name ?? profile.name} — PeladaPro`, url });
      } catch {
        /* */
      }
    } else {
      try {
        await navigator.clipboard.writeText(url);
        toast.success("Link copiado.");
      } catch {
        toast.error("Não foi possível copiar o link.");
      }
    }
  };

  return (
    <div className="space-y-6 py-2">
      {/* Hero */}
      <Card className="overflow-hidden border-border bg-card">
        <div
          className="relative h-56 w-full bg-gradient-to-br from-primary/30 via-primary/10 to-transparent sm:h-72"
          style={
            profile.cover_url || venue?.photo_url
              ? { backgroundImage: `url(${profile.cover_url || venue?.photo_url})`, backgroundSize: "cover", backgroundPosition: "center" }
              : undefined
          }
        >
          {/* Dark overlay so name + avatar legíveis em cima da foto */}
          <div className="absolute inset-0 bg-gradient-to-t from-card via-card/70 to-card/10" />
          <div className="absolute inset-x-0 bottom-0 flex items-end gap-4 p-5">
            <div
              className={cn(
                "flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-4xl shadow-glow ring-2 ring-card/80 sm:h-24 sm:w-24 sm:text-5xl",
                frameClass(profile.frame),
              )}
              style={
                profile.photo_url
                  ? undefined
                  : { background: profile.color + "22", color: profile.color }
              }
            >
              {profile.photo_url ? (
                <img src={profile.photo_url} alt={profile.name} className="h-full w-full object-cover" />
              ) : (
                profile.avatar ?? "🏟️"
              )}
            </div>
            <div className="min-w-0 flex-1 drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]">
              <div className="flex items-center gap-2 text-foreground/80">
                <Building2 className="h-4 w-4 text-primary" />
                <span className="font-mono text-[10px] uppercase tracking-wider">Estabelecimento</span>
              </div>
              <h1 className="font-display text-2xl uppercase tracking-wider text-foreground sm:text-4xl">
                {venue?.name ?? profile.name}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-foreground/85">
                {venue?.city && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" /> {venue.city}
                  </span>
                )}
                {venue?.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5" /> {venue.phone}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-end">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={share} disabled={!venue}>
              <Share2 className="mr-1 h-4 w-4" /> Compartilhar
            </Button>
            <Button
              variant="outline"
              size="sm"
              ref={editButton}
              aria-expanded={editing}
              aria-controls="field-profile-editor"
              onClick={() => editing ? closeEditor() : setEditing(true)}
            >
              <Settings className="mr-1 h-4 w-4" /> Editar perfil
            </Button>
          </div>
        </div>
        {venue?.bio && (
          <p className="border-t border-border bg-surface/40 px-5 py-3 text-sm text-muted-foreground">
            {venue.bio}
          </p>
        )}
      </Card>

      {editing && (
        <section ref={editor} id="field-profile-editor" tabIndex={-1} aria-labelledby="field-profile-editor-title" className="space-y-4">
          {venue ? (
            <VenueProfileEditor
              venue={venue}
              profileId={profile.id}
              onSaved={(updated) => {
                setVenue((current) => ({ ...current, ...updated }));
              }}
              onCancel={closeEditor}
            />
          ) : (
            <Card className="space-y-3 p-5">
              <h2 id="field-profile-editor-title" className="font-display text-xl uppercase tracking-wide">Editar perfil do estabelecimento</h2>
              <p className="text-sm text-muted-foreground">
                {loading ? "Carregando estabelecimento…" : "Abra o Painel para cadastrar seu complexo."}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={closeEditor}>Fechar edição</Button>
                {!loading && <Button asChild><Link to="/painel">Abrir Painel</Link></Button>}
              </div>
            </Card>
          )}
          {venue && <ProfileEditor
            profile={profile}
            mediaOnly
            onSave={async (patch) => {
              await updateProfile(profile.id, patch);
              toast.success("Fotos atualizadas.");
            }}
          />}
        </section>
      )}

      {/* Stats */}
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard icon={Building2} label="Campos" value={subFields.length.toString()} />
        <StatCard icon={DollarSign} label="A partir de" value={cheapest ? `R$ ${cheapest.toFixed(0)}/h` : "—"} />
        <StatCard icon={Calendar} label="Reservas" value={bookingsTotal.toString()} />
        <StatCard
          icon={Inbox}
          label="Pendentes"
          value={bookingsPending.toString()}
          highlight={bookingsPending > 0}
        />
      </div>

      {/* Galeria */}
      {profile.gallery_urls && profile.gallery_urls.length > 0 && (
        <Card className="border-border bg-card p-5">
          <div className="mb-3">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Galeria
            </div>
            <h2 className="font-display text-xl uppercase tracking-wide">
              {profile.gallery_urls.length} foto{profile.gallery_urls.length === 1 ? "" : "s"}
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {profile.gallery_urls.map((url: string, i: number) => (
              <a
                key={url + i}
                href={url}
                target="_blank"
                rel="noreferrer"
                className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-muted"
              >
                <img
                  src={url}
                  alt={`Foto ${i + 1}`}
                  loading="lazy"
                  className="h-full w-full object-cover transition group-hover:scale-105"
                />
              </a>
            ))}
          </div>
        </Card>
      )}

      {/* Campos */}
      <Card className="border-border bg-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Campos do complexo
            </div>
            <h2 className="font-display text-xl uppercase tracking-wide">
              {subFields.length} campo{subFields.length === 1 ? "" : "s"}
            </h2>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/painel">
              <Edit className="mr-1 h-4 w-4" /> Gerenciar campos
            </Link>
          </Button>
        </div>

        {loading ? (
          <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            Carregando…
          </p>
        ) : subFields.length === 0 ? (
          <div className="rounded-md border border-dashed border-border p-6 text-center">
            <p className="text-sm text-muted-foreground">Nenhum campo cadastrado ainda.</p>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {subFields.map((sf) => (
              <Link
                key={sf.id}
                to="/campo/$id"
                params={{ id: sf.id }}
                className="overflow-hidden rounded-lg border border-border bg-surface transition hover:border-primary/40 hover:shadow-glow"
              >
                <div
                  className="aspect-[16/7] w-full bg-muted"
                  style={
                    sf.photo_url
                      ? { backgroundImage: `url(${sf.photo_url})`, backgroundSize: "cover", backgroundPosition: "center" }
                      : undefined
                  }
                />
                <div className="space-y-1 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display text-sm uppercase tracking-wide truncate">{sf.name}</div>
                    <Badge variant="outline" className="border-primary/40 text-primary text-[10px]">
                      {TYPE_LABEL[sf.field_type] ?? sf.field_type}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <DollarSign className="h-3 w-3" />
                    R$ {Number(sf.price_per_hour).toFixed(2)}/h
                    {Array.isArray(sf.pricing_rules) && sf.pricing_rules.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-primary">
                        <Sparkles className="h-2.5 w-2.5" /> dinâmico
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {sf.available_times.length} hor. · {sf.available_days.length} dias
                  </div>
                  {!sf.active && (
                    <Badge variant="outline" className="border-amber-500/40 text-amber-500 text-[10px]">
                      Inativo
                    </Badge>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>

      {/* Conquistas */}
      <Card className="border-border bg-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-primary" />
            <h2 className="font-display text-xl uppercase tracking-wide">Conquistas</h2>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            {unlocked}/{total} desbloqueadas
          </span>
        </div>

        {/* Progresso geral */}
        <div className="mb-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono uppercase tracking-wider text-muted-foreground">
              Progresso geral
            </span>
            <span className="font-mono text-primary">
              {Math.round((unlocked / Math.max(1, total)) * 100)}%
            </span>
          </div>
          <Progress value={(unlocked / Math.max(1, total)) * 100} className="h-2" />
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {achievements.map((a) => (
            <div
              key={a.id}
              className={cn(
                "flex flex-col gap-2 rounded-lg border p-3 transition",
                a.unlocked
                  ? "border-primary/30 bg-primary/5"
                  : "border-border bg-surface",
              )}
            >
              <div className="flex items-start gap-3">
                <div
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-xl",
                    a.unlocked ? "bg-primary/15" : "bg-muted",
                  )}
                >
                  {a.unlocked ? a.emoji : <Lock className="h-4 w-4 text-muted-foreground" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    {a.title}
                    {a.unlocked && <CheckCircle2 className="h-3.5 w-3.5 text-primary" />}
                  </div>
                  <p className="text-xs text-muted-foreground">{a.description}</p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {a.current}/{a.target}
                </span>
              </div>
              <Progress
                value={a.progress * 100}
                className={cn("h-1.5", !a.unlocked && "opacity-70")}
              />
              {!a.unlocked && (
                <p className="text-[11px] text-muted-foreground">
                  <span className="font-mono uppercase tracking-wider text-primary/80">Falta:</span>{" "}
                  {a.remaining}
                </p>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  highlight,
}: {
  icon: typeof Building2;
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <Card
      className={cn(
        "flex items-center gap-3 border-border bg-card p-4",
        highlight && "border-primary/40 bg-primary/5",
      )}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          {label}
        </div>
        <div className="font-display text-lg">{value}</div>
      </div>
    </Card>
  );
}
