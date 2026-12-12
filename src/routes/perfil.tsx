import { LocalReservationList } from "@/components/LocalReservationList";
import { createFileRoute, Outlet, useChildMatches, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useProtectedAccess } from "@/lib/useProtectedAccess";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { PlayerDashboard } from "@/components/PlayerDashboard";
import { MyTeams } from "@/components/MyTeams";
import { FieldDashboard } from "@/components/FieldDashboard";
import { RefereeDashboard } from "@/components/RefereeDashboard";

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

  const userId = access.session?.user.id;
  return <div className="space-y-6">
    {userId && <MyTeams key={userId} userId={userId} showEmpty={activeProfile.type === "team"} />}
    {(activeProfile.type === "player" || activeProfile.type === "team") && <LocalReservationList role="player" id={userId} />}
    {activeProfile.type === "player" && <PlayerDashboard profile={activeProfile} isOwner />}
    {activeProfile.type === "field" && <FieldDashboard profile={activeProfile} />}
    {activeProfile.type === "referee" && <RefereeDashboard profile={activeProfile} />}
  </div>;
}
