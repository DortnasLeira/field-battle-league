import { ThemeSwitch } from "@/components/ThemeSwitch";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { Trophy, MapPin, Swords, Shield, UserPlus, LogOut, ChevronsUpDown, Plus, LogIn, User, Settings, Search, Award, BarChart3, Building2, LayoutDashboard } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useAuth, isBusinessAccount, PROFILE_TYPE_LABEL, PROFILE_TYPE_EMOJI, frameClass } from "@/lib/auth";
import { toast } from "sonner";

// Não logado: apenas Buscar e Campos
const loggedOutLinks = [
  { to: "/buscar", label: "Buscar", icon: Search },
  { to: "/campos", label: "Campos", icon: MapPin },
] as const;

// Esportista logado (não vê /arbitragem nem /complexo)
const sportistLinks = [
  { to: "/buscar", label: "Buscar", icon: Search },
  { to: "/ligas", label: "Ligas", icon: Trophy },
  { to: "/ranking", label: "Ranking", icon: BarChart3 },
  { to: "/campos", label: "Campos", icon: MapPin },
  { to: "/vagas", label: "Vagas", icon: UserPlus },
  { to: "/desafios", label: "Desafios", icon: Swords },
  { to: "/pro", label: "PRO", icon: Trophy },
] as const;

// Business com perfil Campo (NÃO vê /arbitragem)
const fieldBusinessLinks = [
  { to: "/buscar", label: "Buscar", icon: Search },
  { to: "/ligas", label: "Ligas", icon: Trophy },
  { to: "/campos", label: "Campos", icon: MapPin },
  { to: "/desafios", label: "Desafios", icon: Swords },
] as const;

// Business com perfil Árbitro (exclusivo: vê /arbitragem, NÃO vê /complexo)
const refereeBusinessLinks = [
  { to: "/buscar", label: "Buscar", icon: Search },
  { to: "/ligas", label: "Ligas", icon: Trophy },
  { to: "/campos", label: "Campos", icon: MapPin },
  { to: "/desafios", label: "Desafios", icon: Swords },
  { to: "/arbitragem", label: "Arbitragem", icon: Award },
] as const;

// Business sem perfil definido ainda
const businessFallbackLinks = [
  { to: "/buscar", label: "Buscar", icon: Search },
  { to: "/campos", label: "Campos", icon: MapPin },
] as const;

const PROTECTED = new Set<string>(["/perfil", "/vagas", "/desafios", "/arbitragem", "/painel", "/ligas", "/ranking", "/pro"]);

export function Header() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { session, accountType, profiles } = useAuth();
  const navigate = useNavigate();
  const isActive = (to: string) => pathname.startsWith(to);
  const isBusiness = isBusinessAccount(accountType);
  const hasFieldProfile = profiles.some((p) => p.type === "field");
  const hasRefereeProfile = profiles.some((p) => p.type === "referee");
  const links = !session
    ? loggedOutLinks
    : isBusiness
      ? hasRefereeProfile && !hasFieldProfile
        ? refereeBusinessLinks
        : hasFieldProfile
          ? fieldBusinessLinks
          : businessFallbackLinks
      : sportistLinks;
  const cols = links.length;

  const handleNav = (to: string) => (e: React.MouseEvent) => {
    if (!session && PROTECTED.has(to)) {
      e.preventDefault();
      toast.error("Faça login para acessar.");
      navigate({ to: "/auth", search: { redirect: to } });
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-nav text-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 sm:gap-4 px-3 sm:px-6">
        <Link to="/campos" className="flex items-center gap-2">
          <img className="h-12 w-12 shrink-0" src="/peladapro-shield.svg" alt="" />
          <span className="flex flex-col text-white">
            <span className="text-base font-extrabold leading-none tracking-tight">PELADA<br />PRO</span>
            <span className="mt-1 text-[9px] font-semibold tracking-[.12em] text-nav-caption">FIELD BATTLE LEAGUE</span>
          </span>
        </Link>

        <nav className="ml-auto hidden items-center gap-1 xl:flex">
          {links.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              onClick={handleNav(to)}
              className={cn(
                "group inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive(to)
                  ? "bg-white/15 text-white"
                  : "text-nav-caption hover:bg-white/10 hover:text-white",
              )}
            >
              <Icon className={cn("h-4 w-4", isActive(to) && "text-nav-caption")} />
              <span className="font-display uppercase tracking-wide">{label}</span>
            </Link>
          ))}
        </nav>

        <ThemeSwitch />
        <ProfileSwitcher />
      </div>

      <nav
        className="grid overflow-x-auto border-t border-white/20 bg-nav xl:hidden"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(68px, 1fr))` }}
      >
        {links.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            onClick={handleNav(to)}
            className={cn(
              "flex flex-col items-center gap-1 py-2 text-[10px] uppercase tracking-wide",
              isActive(to) ? "bg-white/15 text-white" : "text-nav-caption",
            )}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </header>
  );
}

function ProfileSwitcher() {
  const { session, profiles, activeProfile, accountType, setActive, signOut } = useAuth();
  const navigate = useNavigate();

  if (!session) {
    return (
      <Button size="sm" className="bg-gradient-primary text-primary-foreground" onClick={() => navigate({ to: "/auth" })}>
        <LogIn className="mr-1 h-4 w-4" /> Entrar
      </Button>
    );
  }

  if (!activeProfile) {
    return (
      <Button size="sm" variant="outline" onClick={() => navigate({ to: "/onboarding" })}>
        <Plus className="mr-1 h-4 w-4" /> Criar perfil
      </Button>
    );
  }

  const isBusiness = isBusinessAccount(accountType);
  const hasFieldProfile = profiles.some((p) => p.type === "field");
  const hasRefereeProfile = profiles.some((p) => p.type === "referee");

  const profileButton = (
    <button
      className="flex items-center gap-2 rounded-md border border-border bg-surface text-foreground px-2.5 py-1.5 transition hover:border-primary/40"
      title={isBusiness ? "Abrir menu" : "Trocar perfil"}
    >
      <div
        className={cn("flex h-8 w-8 items-center justify-center rounded-md text-lg", frameClass(activeProfile.frame))}
        style={{ background: activeProfile.color + "22", color: activeProfile.color }}
      >
        {activeProfile.avatar ?? PROFILE_TYPE_EMOJI[activeProfile.type]}
      </div>
      <div className="hidden min-w-0 max-w-44 text-left leading-tight sm:block">
        <div className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
          {PROFILE_TYPE_LABEL[activeProfile.type]}
        </div>
        <div className="line-clamp-2 break-words text-xs font-semibold" title={activeProfile.nickname || activeProfile.name}>{activeProfile.nickname || activeProfile.name}</div>
      </div>
      <ChevronsUpDown className="ml-1 h-3.5 w-3.5 text-muted-foreground" />
    </button>
  );

  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{profileButton}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {isBusiness ? (
            <>
              <DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {activeProfile.nickname || activeProfile.name}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => navigate({ to: "/perfil" })}>
                <User className="mr-2 h-4 w-4" /> Meu perfil
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate({ to: "/painel" })}>
                <LayoutDashboard className="mr-2 h-4 w-4" /> Painel
              </DropdownMenuItem>
              {hasFieldProfile && (
                <DropdownMenuItem onClick={() => navigate({ to: "/painel" })}>
                  <Building2 className="mr-2 h-4 w-4" /> Gerenciar Campos
                </DropdownMenuItem>
              )}
              {hasRefereeProfile && (
                <DropdownMenuItem onClick={() => navigate({ to: "/arbitragem" })}>
                  <Award className="mr-2 h-4 w-4" /> Arbitragem
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => navigate({ to: "/perfil/editar" })}>
                <Settings className="mr-2 h-4 w-4" /> Editar perfil
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={async () => {
                  await signOut();
                  toast.success("Sessão encerrada.");
                  navigate({ to: "/auth" });
                }}
                className="text-destructive focus:text-destructive"
              >
                <LogOut className="mr-2 h-4 w-4" /> Sair
              </DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {activeProfile.nickname || activeProfile.name}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => navigate({ to: "/perfil" })}>
                <User className="mr-2 h-4 w-4" /> Meu perfil
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate({ to: "/perfil/editar" })}>
                <Settings className="mr-2 h-4 w-4" /> Editar perfil
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Trocar perfil
              </DropdownMenuLabel>
              {profiles.map((p) => (
                <DropdownMenuItem
                  key={p.id}
                  onClick={async () => {
                    try {
                    await setActive(p.id);
                    toast.success(`Perfil ${PROFILE_TYPE_LABEL[p.type]} ativado.`);
                    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível trocar de perfil."); }
                  }}
                  className="gap-3"
                >
                  <div
                    className={cn("flex h-8 w-8 items-center justify-center rounded-md text-base", frameClass(p.frame))}
                    style={{ background: p.color + "22", color: p.color }}
                  >
                    {p.avatar ?? PROFILE_TYPE_EMOJI[p.type]}
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-semibold">{p.nickname || p.name}</div>
                    <div className="font-mono text-[9px] uppercase text-muted-foreground">{PROFILE_TYPE_LABEL[p.type]}</div>
                  </div>
                  {p.id === activeProfile.id && <span className="text-[10px] text-primary">●</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => navigate({ to: "/onboarding" })}>
                <Plus className="mr-2 h-4 w-4" /> Adicionar tipo de perfil
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={async () => {
                  await signOut();
                  toast.success("Sessão encerrada.");
                  navigate({ to: "/auth" });
                }}
                className="text-destructive focus:text-destructive"
              >
                <LogOut className="mr-2 h-4 w-4" /> Sair
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
