import { MapPin } from "lucide-react";
import { Card } from "@/components/ui/card";
import { LeaguePlayerStats } from "@/components/LeaguePlayerStats";
import { frameClass, type UserProfile } from "@/lib/auth";
import { cn } from "@/lib/utils";

export function PlayerDashboard({ profile }: { profile: UserProfile }) {
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const details = [
    ["Posição", profile.position],
    ["Nível", profile.level],
    ["Idade", profile.age],
    ["Gênero", profile.gender],
    ["Pé dominante", profile.preferred_foot],
    ["Campos", profile.field_types?.join(", ")],
  ].filter(([, value]) => value);

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden border-border bg-card">
        {profile.cover_url && <img src={profile.cover_url} alt="" className="h-36 w-full object-cover sm:h-52" />}
        <div className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-4">
            <div className={cn("flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-primary/10 text-3xl font-bold text-primary-ink", frameClass(profile.frame))}>
              {profile.photo_url ? <img src={profile.photo_url} alt="" className="h-full w-full object-cover" /> : initials || "⚽"}
            </div>
            <div className="min-w-0 grow">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary-ink">Jogador</p>
              <h1 className="break-words text-2xl sm:text-4xl">{profile.name}</h1>
              {profile.nickname && <p className="break-words text-sm text-muted-foreground">{profile.nickname}</p>}
              {profile.city && <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="h-4 w-4 shrink-0" />{profile.city}</p>}
            </div>
          </div>
          {profile.bio && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{profile.bio}</p>}
          {details.length > 0 && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {details.map(([label, value]) => <div key={label} className="rounded-lg bg-surface p-3">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="break-words text-sm font-semibold">{value}</dd>
            </div>)}
          </dl>}
        </div>
      </Card>
      <LeaguePlayerStats key={profile.id} profileId={profile.id} />
    </div>
  );
}
