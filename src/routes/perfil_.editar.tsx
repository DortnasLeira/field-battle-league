import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  useAuth,
  PROFILE_TYPE_LABEL,
  PROFILE_TYPE_EMOJI,
} from "@/lib/auth";
import { useProtectedAccess } from "@/lib/useProtectedAccess";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { ProfileEditor } from "@/components/ProfileEditor";

export const Route = createFileRoute("/perfil_/editar")({
  head: () => ({ meta: [
    { title: "Editar perfil — PeladaPro" },
    { name: "description", content: "Atualize fotos e informações do seu perfil e revise sua bio com OpenAI no PeladaPro." },
    { property: "og:title", content: "Editar perfil — PeladaPro" },
    { property: "og:description", content: "Edite seu perfil e crie uma bio para jogador, time, árbitro ou estabelecimento." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: PerfilPage,
});

function PerfilPage() {
  const access = useProtectedAccess("auth", { redirectBack: "/perfil/editar" });
  const { profiles, activeProfile, updateProfile, deleteProfile } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (access.status === "ready" && profiles.length === 0) {
      navigate({ to: "/onboarding" });
    }
  }, [access.status, profiles.length, navigate]);

  if (access.status === "loading") return <RouteLoadingSkeleton label="Carregando edição de perfil" />;
  if (!activeProfile) return <RouteLoadingSkeleton label="Carregando perfil ativo" />;

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
            <Link to="/perfil"><ArrowLeft className="mr-1 h-4 w-4" /> Voltar ao perfil</Link>
          </Button>
          <h1 className="font-display text-3xl uppercase tracking-wide sm:text-4xl">Editar perfil</h1>
          <p className="text-sm text-muted-foreground">
            Personalize seu perfil para a comunidade PeladaPro.
          </p>
        </div>
        <Badge className="bg-primary/15 text-primary hover:bg-primary/20">
          {PROFILE_TYPE_EMOJI[activeProfile.type]} {PROFILE_TYPE_LABEL[activeProfile.type]} ATIVO
        </Badge>
      </div>

      <ProfileEditor
        key={activeProfile.id}
        profile={activeProfile}
        onSave={async (patch) => {
          await updateProfile(activeProfile.id, patch);
          toast.success("Perfil atualizado!");
        }}
        onDelete={async () => {
          if (!confirm("Remover este perfil? Esta ação não pode ser desfeita.")) return;
          await deleteProfile(activeProfile.id);
          toast.success("Perfil removido.");
          navigate({ to: "/perfil" });
        }}
      />
    </div>
  );
}
