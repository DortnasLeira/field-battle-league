import { ThemeSwitch } from "@/components/ThemeSwitch";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, type CSSProperties } from "react";
import { Trophy, MapPin, Swords, UserPlus, LogOut, ChevronsUpDown, Plus, LogIn, User, Search, Award, BarChart3, LayoutDashboard } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMagneticScrub } from "@/lib/useMagneticScrub";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useAuth, isBusinessAccount, PROFILE_TYPE_LABEL, PROFILE_TYPE_EMOJI, ALLOWED_PROFILE_TYPES, frameClass } from "@/lib/auth";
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

type MenuLink = (typeof sportistLinks | typeof fieldBusinessLinks | typeof refereeBusinessLinks)[number];
const iconTilt: Partial<Record<MenuLink["to"], number>> = { "/buscar": -13, "/ligas": -6, "/campos": 0, "/desafios": 15 };

export function Header() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { session, accountType, profiles } = useAuth();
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
  const activeIndex = links.findIndex(({ to }) => pathname === to || pathname.startsWith(to + "/"));

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-nav text-nav-foreground">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 sm:gap-4 px-3 sm:px-6">
        <Link to="/campos" className="flex items-center gap-2">
          <img className="h-12 w-12 shrink-0" src="/peladapro-shield.svg" alt="" />
          <span className="flex flex-col text-nav-foreground">
            <span className="text-base font-extrabold leading-none tracking-tight">PELADA<br />PRO</span>
            <span className="mt-1 text-[9px] font-semibold tracking-[.12em] text-nav-caption">FIELD BATTLE LEAGUE</span>
          </span>
        </Link>

        <HeaderNavigation links={links} activeIndex={activeIndex} />

        <ThemeSwitch />
        <ProfileSwitcher />
      </div>

      <HeaderNavigation links={links} activeIndex={activeIndex} compact />
    </header>
  );
}

function HeaderNavigation({ links, activeIndex, compact = false }: {
  links: readonly MenuLink[];
  activeIndex: number;
  compact?: boolean;
}) {
  const nav = useRef<HTMLElement>(null);
  const track = useMagneticScrub<HTMLDivElement>("menu");
  const activeRoute = links[activeIndex]?.to;
  const previousRoute = useRef(activeRoute);

  useEffect(() => {
    const element = nav.current;
    const link = element?.querySelector<HTMLElement>("[data-current]");
    const changed = previousRoute.current !== activeRoute;
    previousRoute.current = activeRoute;
    if (!element?.clientWidth || !link) return;

    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (compact) {
      const bounds = element.getBoundingClientRect();
      const item = link.getBoundingClientRect();
      const delta = item.left < bounds.left ? item.left - bounds.left : Math.max(0, item.right - bounds.right);
      if (delta) element.scrollBy({ left: delta, behavior: reducedMotion || !changed ? "instant" : "smooth" });
    }
    if (!changed || reducedMotion) return;

    const tilt = activeRoute ? iconTilt[activeRoute] ?? 8 : 0;
    const animation = link.querySelector("svg")?.animate([
      { transform: "translateY(1px) scale(.86)", offset: 0 },
      { transform: `translateY(-3px) rotate(${tilt}deg) scale(1.23)`, offset: .48 },
      { transform: `translateY(1px) rotate(${-tilt / 3}deg) scale(.98)`, offset: .78 },
      { transform: "none", offset: 1 },
    ], { duration: 390, easing: "cubic-bezier(.22,.74,.24,1)" });
    return () => animation?.cancel();
  }, [activeRoute, compact, links]);

  return (
    <nav ref={nav} aria-label="Menu principal" className={compact
      ? "header-nav header-nav--compact overflow-x-auto border-t border-nav-caption/20 xl:hidden"
      : "header-nav ml-auto hidden min-w-0 max-w-3xl flex-1 xl:block"}>
      <div ref={track} className="header-nav-track magnetic-track" data-magnetic-menu style={{ "--nav-count": links.length } as CSSProperties}>
        <span className="header-nav-indicator magnetic-thumb" aria-hidden="true" />
        {links.map(({ to, label, icon: Icon }, index) => (
          <Link key={to} to={to} draggable={false} aria-label={label} aria-current={activeIndex === index ? "page" : undefined}
            data-current={activeIndex === index || undefined} className="header-nav-link">
            <Icon aria-hidden="true" />
            <span aria-hidden="true" className="header-nav-label">{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}

function ProfileSwitcher() {
  const { session, profiles, activeProfile, accountType, profilesLoaded, profileError, refreshProfiles, setActive, signOut } = useAuth();
  const navigate = useNavigate();

  if (!session) {
    return (
      <Button asChild size="sm" className="bg-gradient-primary text-primary-foreground">
        <Link to="/auth"><LogIn className="mr-1 h-4 w-4" /> Entrar</Link>
      </Button>
    );
  }

  if (profileError) {
    return <Button size="sm" variant="outline" onClick={() => void refreshProfiles()}>Recarregar perfis</Button>;
  }

  if (!profilesLoaded) return null;
  if (!activeProfile) {
    return (
      <Button asChild size="sm" variant="outline">
        <Link to="/onboarding"><Plus className="mr-1 h-4 w-4" /> Criar perfil</Link>
      </Button>
    );
  }

  const isSportist = !isBusinessAccount(accountType) && (activeProfile.type === "player" || activeProfile.type === "team");
  const canAddProfile = isSportist && ALLOWED_PROFILE_TYPES.sportist.some(
    (type) => !profiles.some((profile) => profile.type === type),
  );
  const name = activeProfile.nickname || activeProfile.name;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-foreground transition hover:border-primary/40"
          title="Menu do perfil" aria-label={`Menu do perfil ${name}`}>
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md text-lg", frameClass(activeProfile.frame))}
            style={{ background: activeProfile.color + "22", color: activeProfile.color }}>
            {activeProfile.photo_url
              ? <img alt="" src={activeProfile.photo_url} className="h-full w-full object-cover" />
              : activeProfile.avatar ?? PROFILE_TYPE_EMOJI[activeProfile.type]}
          </span>
          <span className="hidden min-w-0 max-w-44 text-left leading-tight sm:block">
            <span className="block font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{PROFILE_TYPE_LABEL[activeProfile.type]}</span>
            <span className="line-clamp-2 break-words text-xs font-semibold">{name}</span>
          </span>
          <ChevronsUpDown className="ml-1 h-3.5 w-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1.5rem)]">
        <DropdownMenuLabel className="break-words text-xs text-muted-foreground">{name}</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link to="/perfil"><User className="mr-2 h-4 w-4" /> Meu perfil</Link>
        </DropdownMenuItem>
        {activeProfile.type === "field" && (
          <DropdownMenuItem asChild>
            <Link to="/painel"><LayoutDashboard className="mr-2 h-4 w-4" /> Painel</Link>
          </DropdownMenuItem>
        )}
        {activeProfile.type === "referee" && (
          <DropdownMenuItem asChild>
            <Link to="/arbitragem"><Award className="mr-2 h-4 w-4" /> Arbitragem</Link>
          </DropdownMenuItem>
        )}
        {isSportist && (profiles.length > 1 || canAddProfile) && (
          <>
            <DropdownMenuSeparator />
            {profiles.length > 1 && (
              <>
                <DropdownMenuLabel className="text-xs text-muted-foreground">Trocar perfil</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={activeProfile.id} onValueChange={async (id) => {
                  if (id === activeProfile.id) return;
                  try {
                    await setActive(id);
                    await navigate({ to: "/perfil", search: {} });
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "Não foi possível trocar de perfil.");
                  }
                }}>
                  {profiles.map((profile) => (
                    <DropdownMenuRadioItem key={profile.id} value={profile.id} className="gap-2">
                      <span aria-hidden="true">{PROFILE_TYPE_EMOJI[profile.type]}</span>
                      <div className="min-w-0 break-words">
                        <div className="font-semibold">{profile.nickname || profile.name}</div>
                        <div className="text-xs text-muted-foreground">{PROFILE_TYPE_LABEL[profile.type]}</div>
                      </div>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </>
            )}
            {canAddProfile && (
              <DropdownMenuItem asChild>
                <Link to="/onboarding"><Plus className="mr-2 h-4 w-4" /> Adicionar tipo de perfil</Link>
              </DropdownMenuItem>
            )}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={async () => {
          try {
            await signOut();
            await navigate({ to: "/auth", search: {}, replace: true });
            toast.success("Sessão encerrada.");
          } catch {
            toast.error("Não foi possível encerrar a sessão. Tente novamente.");
          }
        }} className="text-destructive focus:bg-destructive/10 focus:text-destructive">
          <LogOut className="mr-2 h-4 w-4" /> Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
