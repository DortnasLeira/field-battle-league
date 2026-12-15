import { useEffect, useState } from "react";
import { createFileRoute, Outlet, useChildMatches, Link } from "@tanstack/react-router";
import { Eye, Pencil, Share2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useProtectedAccess } from "@/lib/useProtectedAccess";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { PlayerDashboard } from "@/components/PlayerDashboard";
import { MyTeams } from "@/components/MyTeams";
import { FieldDashboard } from "@/components/FieldDashboard";
import { RefereeDashboard } from "@/components/RefereeDashboard";
import { ProfileEditor } from "@/components/ProfileEditor";
import { LocalReservationList } from "@/components/LocalReservationList";
import { useAuth, type UserProfile } from "@/lib/auth";

export const Route = createFileRoute("/perfil")({
  validateSearch: (search: Record<string, unknown>): { editar?: boolean } =>
    search.editar === true ? { editar: true } : {},
  head: () => ({
    meta: [
      { title: "Meu Perfil — PeladaPro" },
      { name: "description", content: "Seu perfil e suas atividades no PeladaPro." },
    ],
  }),
  component: PerfilPage,
});

function PerfilPage() {
  const children = useChildMatches();
  return children.length ? <Outlet /> : <OwnProfilePage />;
}

function OwnProfilePage() {
  const { editar } = Route.useSearch();
  const { profileError, refreshProfiles } = useAuth();
  const access = useProtectedAccess("auth", { redirectBack: "/perfil" });
  if (access.status === "loading") return <RouteLoadingSkeleton label="Carregando perfil" />;

  const { activeProfile } = access;
  if (!activeProfile) {
    return (
      <Card className="space-y-3 border-dashed border-border bg-card p-10 text-center">
        {profileError ? <>
          <p role="alert">{profileError}</p>
          <Button onClick={() => void refreshProfiles()}>Tentar novamente</Button>
        </> : <>
          <p className="text-sm text-muted-foreground">Crie um perfil para começar.</p>
          <Button asChild><Link to="/onboarding">Criar perfil</Link></Button>
        </>}
      </Card>
    );
  }

  const startEditing = editar === true;
  if (activeProfile.type === "field") return <FieldDashboard key={activeProfile.id} profile={activeProfile} startEditing={startEditing} />;
  if (activeProfile.type === "referee") return <RefereeDashboard key={activeProfile.id} profile={activeProfile} startEditing={startEditing} />;
  return <SportProfile key={activeProfile.id} profile={activeProfile} startEditing={startEditing} />;
}

function SportProfile({ profile, startEditing }: { profile: UserProfile; startEditing: boolean }) {
  const { updateProfile, deleteProfile } = useAuth();
  const [editing, setEditing] = useState(startEditing);
  const isTeam = profile.type === "team";

  useEffect(() => {
    if (startEditing) setEditing(true);
  }, [startEditing]);

  const copyPublicProfile = async () => {
    const url = new URL("/jogador/" + encodeURIComponent(profile.id), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link do perfil público copiado.");
    } catch {
      toast.error("Não foi possível copiar. Abra o perfil público e copie o endereço.");
    }
  };

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="font-semibold">Meu perfil</p>
      <div className="flex flex-wrap gap-2">
        {!isTeam && <Button asChild variant="outline"><Link to="/jogador/$id" params={{ id: profile.id }}>
          <Eye className="mr-1.5 h-4 w-4" /> Ver perfil público
        </Link></Button>}
        {!isTeam && <Button variant="outline" onClick={copyPublicProfile}><Share2 className="mr-1.5 h-4 w-4" /> Copiar link</Button>}
        <Button onClick={() => setEditing(!editing)} aria-expanded={editing}>
          <Pencil className="mr-1.5 h-4 w-4" /> Editar perfil
        </Button>
      </div>
    </div>
    {editing && <section aria-label="Editar perfil">
      <ProfileEditor profile={profile} onCancel={() => setEditing(false)} onSave={async (patch) => {
        await updateProfile(profile.id, patch);
        toast.success("Perfil atualizado.");
        setEditing(false);
      }} onDelete={async () => {
        if (!window.confirm("Remover este perfil? Esta ação não pode ser desfeita.")) return;
        try {
          await deleteProfile(profile.id);
          toast.success("Perfil removido.");
        } catch {
          toast.error("Não foi possível remover o perfil.");
        }
      }} />
    </section>}
    {isTeam ? <Card className="space-y-2 p-5 sm:p-6">
      {profile.cover_url && <img alt="" src={profile.cover_url} className="mb-3 h-36 w-full rounded-lg object-cover sm:h-52" />}
      {profile.photo_url && <img alt="" src={profile.photo_url} className="mb-3 h-16 w-16 rounded-xl object-cover" />}
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary-ink"><Users className="h-4 w-4" /> Perfil de time</p>
      <h1 className="break-words text-2xl sm:text-4xl">{profile.name}</h1>
      {profile.bio && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{profile.bio}</p>}
      <p className="text-sm text-muted-foreground">Acesse um clube em Meus times para ver o elenco e as opções disponíveis para sua função.</p>
    </Card> : <PlayerDashboard profile={profile} />}
    <MyTeams userId={profile.user_id} showEmpty={isTeam} />
    {!!profile.gallery_urls?.length && <Card className="space-y-3 p-5">
      <h2 className="text-xl">Galeria</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {profile.gallery_urls.map((url, index) => <img key={url + index} alt={"Foto " + (index + 1)} src={url} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />)}
      </div>
    </Card>}
    <LocalReservationList role="player" id={profile.user_id} />
  </div>;
}
