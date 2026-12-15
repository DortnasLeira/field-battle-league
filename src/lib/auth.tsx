import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type ProfileType = "player" | "team" | "field" | "referee";
export type AccountType = "sportist" | "business_field" | "business_referee";

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  sportist: "Esportista",
  business_field: "Business Campo",
  business_referee: "Business Árbitro",
};

export const ALLOWED_PROFILE_TYPES: Record<AccountType, ProfileType[]> = {
  sportist: ["player", "team"],
  business_field: ["field"],
  business_referee: ["referee"],
};

export function isBusinessAccount(t: AccountType | null): boolean {
  return t === "business_field" || t === "business_referee";
}


export type UserProfile = {
  id: string;
  user_id: string;
  type: ProfileType;
  name: string;
  nickname: string | null;
  bio: string | null;
  city: string | null;
  avatar: string | null;
  color: string;
  frame: string;
  position: string | null;
  level: string | null;
  founded: number | null;
  capacity: number | null;
  field_type: string | null;
  price_per_hour: number | null;
  address: string | null;
  age: number | null;
  gender: string | null;
  preferred_foot: string | null;
  field_types: string[] | null;
  photo_url?: string | null;
  preferred_field?: string | null;
  cover_url?: string | null;
  gallery_urls?: string[] | null;
};

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  profilesLoaded: boolean;
  profileError: string | null;
  recovery: boolean;
  finishRecovery: () => void;
  profiles: UserProfile[];
  activeProfile: UserProfile | null;
  accountType: AccountType | null;
  refreshProfiles: () => Promise<void>;
  setActive: (profileId: string) => Promise<void>;
  signOut: () => Promise<void>;
  upsertProfile: (p: Partial<UserProfile> & { type: ProfileType; name: string }) => Promise<UserProfile | null>;
  updateProfile: (id: string, patch: Partial<UserProfile>) => Promise<void>;
  deleteProfile: (id: string) => Promise<void>;
  setAccountType: (t: AccountType) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [accountType, setAccountTypeState] = useState<AccountType | null>(null);
  const [profilesLoaded, setProfilesLoaded] = useState(false);

  const accountId = useRef<string | undefined>(undefined);
  const generation = useRef(0);
  const switching = useRef(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState(false);
  const finishRecovery = useCallback(() => setRecovery(false), []);
  const userId = session?.user.id;
  // Bootstrap session
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (accountId.current !== next?.user.id) {
        accountId.current = next?.user.id;
        generation.current++;
        setProfilesLoaded(false);
        setProfileError(null);
        setProfiles([]);
        setActiveId(null);
        setAccountTypeState(null);
        setRecovery(false);
      }
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") setRecovery(false);
      setSession(next);
      setLoading(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const refreshProfiles = useCallback(async () => {
    if (loading) return;
    if (!userId) {
      setProfiles([]);
      setActiveId(null);
      setAccountTypeState(null);
      setProfilesLoaded(true);
      return;
    }
    const request = ++generation.current;
    const [profileResult, activeResult, accountResult] = await Promise.all([
      supabase.from("user_profiles").select("*").eq("user_id", userId).order("created_at"),
      supabase.from("active_profile").select("profile_id").eq("user_id", userId).maybeSingle(),
      supabase.from("user_account_types" as never).select("account_type").eq("user_id", userId).maybeSingle(),
    ]);
    if (request !== generation.current || userId !== accountId.current) return;
    if (profileResult.error || activeResult.error || accountResult.error) {
      setProfileError("Não foi possível carregar seus perfis. Tente novamente.");
      setProfilesLoaded(true);
      return;
    }
    setProfileError(null);
    const profs = profileResult.data;
    const act = activeResult.data;
    const acct = accountResult.data;
    const list: UserProfile[] = (profs ?? []).map((profile) => ({ ...profile, gallery_urls: profile.gallery ?? [] }));
    setProfiles(list);
    setAccountTypeState(((acct as { account_type?: AccountType } | null)?.account_type) ?? null);
    if (act?.profile_id && list.some((p) => p.id === act.profile_id)) {
      setActiveId(act.profile_id);
    } else if (list.length > 0) {
      setActiveId(list[0].id);

    } else {
      setActiveId(null);
    }
    setProfilesLoaded(true);
  }, [userId, loading]);

  useEffect(() => {
    refreshProfiles();
  }, [refreshProfiles]);

  const setActive = useCallback(
    async (profileId: string) => {
      if (!userId || !profiles.some(profile => profile.id === profileId)) throw new Error("Perfil indisponível nesta conta.");
      if (switching.current) throw new Error("Aguarde a troca de perfil.");
      switching.current = true;
      try {
        const {error} = await supabase.from("active_profile").upsert({ user_id: userId, profile_id: profileId });
        if (error) throw new Error(error.message);
        if (accountId.current === userId) {
          generation.current++;
          setActiveId(profileId);
        }
      } finally { switching.current = false; }
    },
    [userId, profiles],
  );

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setProfiles([]);
    setActiveId(null);
    setAccountTypeState(null);
  }, []);

  const setAccountType = useCallback(
    async (t: AccountType) => {
      if (!session?.user) throw new Error("Não autenticado");
      if (accountType && accountType !== t) {
        throw new Error("Tipo de conta já definido e não pode ser alterado.");
      }
      const { error } = await supabase
        .from("user_account_types" as never)
        .insert({ user_id: session.user.id, account_type: t } as never);
      if (error?.code === "23505") {
        const {data, error: readError} = await supabase.from("user_account_types" as never)
          .select("account_type").eq("user_id", session.user.id).maybeSingle();
        if (readError) throw new Error(readError.message);
        if ((data as {account_type?: AccountType} | null)?.account_type !== t) {
          throw new Error("O tipo de conta já foi definido.");
        }
      } else if (error) throw new Error(error.message);
      if (accountId.current === session.user.id) setAccountTypeState(t);
    },
    [session, accountType],
  );

  const upsertProfile = useCallback<AuthContextValue["upsertProfile"]>(
    async (p) => {
      if (!session?.user) return null;
      const exists = profiles.some((existing) => existing.type === p.type);
      if (exists) {
        throw new Error(
          `Você já possui um perfil de ${PROFILE_TYPE_LABEL[p.type]}. Edite o existente em vez de criar outro.`,
        );
      }
      const payload = { ...p, user_id: session.user.id };
      const { data, error } = await supabase
        .from("user_profiles")
        .insert(payload as never)
        .select()
        .single();
      if (error) throw new Error(error.message);
      await refreshProfiles();
      return data as UserProfile;
    },
    [session, profiles, refreshProfiles],
  );

  const updateProfile = useCallback(
    async (id: string, patch: Partial<UserProfile>) => {
      const { gallery_urls, ...fields } = patch;
      const payload = { ...fields, ...(gallery_urls !== undefined ? { gallery: gallery_urls } : {}) };
      const { error } = await supabase.from("user_profiles").update(payload as never).eq("id", id).select("id").single();
      if (error) throw new Error(error.message);
      await refreshProfiles();
    },
    [refreshProfiles],
  );

  const deleteProfile = useCallback(
    async (id: string) => {
      const {error} = await supabase.from("user_profiles").delete().eq("id", id);
      if (error) throw new Error(error.message);
      await refreshProfiles();
    },
    [refreshProfiles],
  );

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeId) ?? null,
    [profiles, activeId],
  );

  const value: AuthContextValue = {
    session,
    loading,
    profilesLoaded,
    recovery,
    profileError,
    finishRecovery,
    profiles,
    activeProfile,
    accountType,
    refreshProfiles,
    setActive,
    signOut,
    upsertProfile,
    updateProfile,
    deleteProfile,
    setAccountType,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export const PROFILE_TYPE_LABEL: Record<ProfileType, string> = {
  player: "Jogador",
  team: "Time",
  field: "Campo",
  referee: "Árbitro",
};

export const PROFILE_TYPE_EMOJI: Record<ProfileType, string> = {
  player: "⚽",
  team: "🛡️",
  field: "🏟️",
  referee: "🟨",
};

export const FRAMES = [
  { id: "classic", label: "Clássico", ring: "ring-2 ring-border" },
  { id: "gold", label: "Ouro", ring: "ring-2 ring-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.5)]" },
  { id: "neon", label: "Neon", ring: "ring-2 ring-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.5)]" },
  { id: "fire", label: "Fogo", ring: "ring-2 ring-orange-500 shadow-[0_0_20px_rgba(249,115,22,0.6)]" },
  { id: "ice", label: "Gelo", ring: "ring-2 ring-blue-300 shadow-[0_0_20px_rgba(147,197,253,0.5)]" },
] as const;

export function frameClass(frame: string) {
  return FRAMES.find((f) => f.id === frame)?.ring ?? FRAMES[0].ring;
}

export const PRESET_COLORS = [
  "#F59E0B", "#EF4444", "#10B981", "#3B82F6", "#8B5CF6",
  "#EC4899", "#06B6D4", "#F97316", "#84CC16", "#6366F1",
];

export const PRESET_AVATARS_BY_TYPE: Record<ProfileType, string[]> = {
  player: ["⚽", "🏃", "👟", "🥅", "🧤", "💪", "🔥", "⭐", "🎯", "🏆"],
  team: ["🦁", "🦅", "🦈", "🐺", "🐂", "🐆", "🐍", "🦇", "🐉", "👑"],
  field: ["🏟️", "🌿", "🥅", "📍", "🏞️", "⛳", "🌳", "💚", "🔆", "🏗️"],
  referee: ["🟨", "🟥", "📣", "🎽", "🧑‍⚖️", "⏱️", "📋", "🏁", "👁️", "🔔"],
};
