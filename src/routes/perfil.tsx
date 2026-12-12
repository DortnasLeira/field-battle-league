import { LocalReservationList } from "@/components/LocalReservationList";
import { createFileRoute, Outlet, useChildMatches, Link } from "@tanstack/react-router";
import { Trophy, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PROFILE_TYPE_EMOJI, PROFILE_TYPE_LABEL, type ProfileType } from "@/lib/auth";
import { useProtectedAccess } from "@/lib/useProtectedAccess";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { PlayerDashboard } from "@/components/PlayerDashboard";
import { TeamDashboard } from "@/components/TeamDashboard";
import { FieldDashboard } from "@/components/FieldDashboard";
import { RefereeDashboard } from "@/components/RefereeDashboard";
import { teams as mockTeams } from "@/lib/mockData";

export const Route = createFileRoute("/perfil")({
  head: () => ({
    meta: [
      { title: "Meu Perfil — PeladaPro" },
      { name: "description", content: "Resumo do seu perfil de jogador, time ou campo." },
    ],
  }),
  component: PerfilPage,
});

function PerfilPage() {
  const children = useChildMatches();
  const access = useProtectedAccess("auth", { redirectBack: "/perfil" });
  if (access.status === "loading") return <RouteLoadingSkeleton label="Carregando perfil" />;
  if (children.length && access.status === "ready") return <Outlet />;
  const { activeProfile } = access;

  if (!activeProfile) {
    return (
      <Card className="border-dashed border-border bg-card p-10 text-center">
        <p className="text-sm text-muted-foreground">Crie um perfil para começar.</p>
        <Button asChild className="mt-4 bg-gradient-primary text-primary-foreground">
          <Link to="/onboarding">Criar perfil</Link>
        </Button>
      </Card>
    );
  }

  if (activeProfile.type === "player") return <div className="space-y-6"><LocalReservationList role="player" id={access.session?.user.id} /><PlayerDashboard profile={activeProfile} isOwner /></div>;
  if (activeProfile.type === "team") {
    const team = mockTeams[0];
    return <div className="space-y-6"><LocalReservationList role="player" id={access.session?.user.id} /><TeamDashboard team={team} /></div>;
  }
  if (activeProfile.type === "field") return <FieldDashboard profile={activeProfile} />;
  if (activeProfile.type === "referee") return <RefereeDashboard profile={activeProfile} />;
  return <PlaceholderDashboard type={activeProfile.type} />;
}

function PlaceholderDashboard({ type }: { type: ProfileType }) {
  return (
    <Card className="border-dashed border-border bg-card p-12 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-3xl">
        {PROFILE_TYPE_EMOJI[type]}
      </div>
      <h2 className="mt-4 font-display text-2xl uppercase tracking-wide">
        Perfil de {PROFILE_TYPE_LABEL[type]}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        O painel específico para {PROFILE_TYPE_LABEL[type]} será configurado em breve.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Button asChild variant="outline">
          <Link to="/perfil/editar"><Shield className="mr-2 h-4 w-4" /> Editar perfis</Link>
        </Button>
        <Button asChild className="bg-gradient-primary text-primary-foreground">
          <Link to="/ligas"><Trophy className="mr-2 h-4 w-4" /> Ver ligas</Link>
        </Button>
      </div>
    </Card>
  );
}
