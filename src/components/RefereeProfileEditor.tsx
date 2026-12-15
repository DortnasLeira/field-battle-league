import { useState } from "react";
import { Calendar, Clock, DollarSign, Loader2, Plus, Power, Save, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import type { UserProfile } from "@/lib/auth";
import { CityCombobox } from "@/components/CityCombobox";
import { BioAssistant } from "@/components/BioAssistant";
import { cn } from "@/lib/utils";

const DAYS: { id: string; label: string }[] = [
  { id: "mon", label: "Seg" }, { id: "tue", label: "Ter" }, { id: "wed", label: "Qua" },
  { id: "thu", label: "Qui" }, { id: "fri", label: "Sex" }, { id: "sat", label: "Sáb" },
  { id: "sun", label: "Dom" },
];
const TIMES = Array.from({ length: 17 }, (_, i) => `${String(7 + i).padStart(2, "0")}:00`);

const TIER_LABEL: Record<"bronze" | "silver" | "gold", string> = {
  bronze: "Bronze — Iniciante",
  silver: "Prata — Regional",
  gold: "Ouro — Nacional/Federado",
};

type Referee = Tables<"referees">;
type Draft = Pick<Referee, "display_name" | "city" | "bio" | "tier" | "experience_years" | "price_per_game" | "certifications" | "available_days" | "available_times" | "active">;

export function RefereeProfileEditor({ profile, referee, onSaved, onCancel }: {
  profile: UserProfile;
  referee: Referee | null;
  onSaved: (referee: Referee) => void;
  onCancel: () => void;
}) {
  const [ref, setRef] = useState<Draft>(() => referee ? {
    display_name: referee.display_name, city: referee.city, bio: referee.bio, tier: referee.tier,
    experience_years: referee.experience_years, price_per_game: referee.price_per_game,
    certifications: referee.certifications, available_days: referee.available_days,
    available_times: referee.available_times, active: referee.active,
  } : {
    display_name: profile.name, city: profile.city, bio: profile.bio, tier: "bronze",
    experience_years: 0, price_per_game: 0, certifications: [],
    available_days: [], available_times: [], active: true,
  });
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [newCert, setNewCert] = useState("");

  const toggleDay = (d: string) => {
    setRef((s) => ({
      ...s,
      available_days: s.available_days.includes(d)
        ? s.available_days.filter((x) => x !== d)
        : [...s.available_days, d],
    }));
  };
  const toggleTime = (t: string) => {
    setRef((s) => ({
      ...s,
      available_times: s.available_times.includes(t)
        ? s.available_times.filter((x) => x !== t)
        : [...s.available_times, t].sort(),
    }));
  };
  const addCert = () => {
    const v = newCert.trim();
    if (!v) return;
    if (ref.certifications.includes(v)) {
      setNewCert("");
      return;
    }
    setRef({ ...ref, certifications: [...ref.certifications, v] });
    setNewCert("");
  };
  const removeCert = (c: string) => {
    setRef((s) => ({ ...s, certifications: s.certifications.filter((x) => x !== c) }));
  };

  const save = async () => {
    if (saving || aiBusy) return;
    if (!ref.display_name.trim() || !Number.isInteger(ref.experience_years) || ref.experience_years < 0 ||
      !Number.isFinite(ref.price_per_game) || ref.price_per_game < 0) {
      toast.error("Informe um nome, um preço e anos de experiência válidos.");
      return;
    }
    setSaving(true);
    const payload = { ...ref, display_name: ref.display_name.trim(), city: ref.city?.trim() || null, bio: ref.bio?.trim() || null };
    const query = referee
      ? supabase.from("referees").update(payload).eq("referee_id", profile.user_id)
      : supabase.from("referees").insert({ ...payload, referee_id: profile.user_id });
    const { data, error } = await query.select("*").single();
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Perfil profissional atualizado.");
    onSaved(data);
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-4 border-border bg-card p-5">
        <h2 className="font-display text-lg uppercase tracking-wide">Dados profissionais</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="referee-name">Nome de exibição *</Label>
            <Input id="referee-name" value={ref.display_name} onChange={(e) => setRef({ ...ref, display_name: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="referee-city">Cidade</Label>
            <CityCombobox id="referee-city" value={ref.city ?? ""} onChange={(v) => setRef({ ...ref, city: v })} />
          </div>
          <div>
            <Label htmlFor="referee-tier">Categoria</Label>
            <Select value={ref.tier} onValueChange={(v) => setRef({ ...ref, tier: v as Referee["tier"] })}>
              <SelectTrigger id="referee-tier"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="bronze">{TIER_LABEL.bronze}</SelectItem>
                <SelectItem value="silver">{TIER_LABEL.silver}</SelectItem>
                <SelectItem value="gold">{TIER_LABEL.gold}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="referee-experience">Anos de experiência</Label>
            <Input
              id="referee-experience"
              type="number"
              min={0}
              value={ref.experience_years}
              onChange={(e) => setRef({ ...ref, experience_years: Number(e.target.value) || 0 })}
            />
          </div>
          <div>
            <Label htmlFor="referee-price" className="flex items-center gap-1.5"><DollarSign className="h-3.5 w-3.5" /> Preço por jogo (R$)</Label>
            <Input
              id="referee-price"
              type="number"
              min={0}
              step="0.01"
              value={ref.price_per_game}
              onChange={(e) => setRef({ ...ref, price_per_game: Number(e.target.value) || 0 })}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="referee-bio">Bio</Label>
            <Textarea
              id="referee-bio"
              rows={3}
              value={ref.bio ?? ""}
              onChange={(e) => setRef({ ...ref, bio: e.target.value })}
              placeholder="Conte sua experiência, modalidades, federações…"
            />
            <BioAssistant profileId={profile.id} name={ref.display_name} city={ref.city ?? ""} bio={ref.bio ?? ""} onApply={(bio) => setRef((current) => ({ ...current, bio }))} onBusyChange={setAiBusy} />
          </div>
          <div className="sm:col-span-2 flex items-center justify-between rounded-md border border-border bg-surface px-4 py-3">
            <div className="flex items-center gap-2">
              <Power className={cn("h-4 w-4", ref.active ? "text-emerald-500" : "text-amber-500")} />
              <div>
                <div className="text-sm font-semibold">{ref.active ? "Disponível" : "Indisponível"}</div>
                <div className="text-[11px] text-muted-foreground">
                  {ref.active ? "Aparece nas buscas e pode receber pedidos." : "Oculto e sem novos pedidos."}
                </div>
              </div>
            </div>
            <Switch aria-label="Disponível para novos pedidos" checked={ref.active} onCheckedChange={(v) => setRef({ ...ref, active: v })} />
          </div>
        </div>
      </Card>

      <Card className="space-y-4 border-border bg-card p-5">
        <h2 className="font-display text-lg uppercase tracking-wide">Certificações</h2>
        <div className="flex gap-2">
          <Input
            aria-label="Nova certificação" value={newCert}
            onChange={(e) => setNewCert(e.target.value)}
            placeholder="Ex: CBF Bronze, FPF Regional…"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCert(); } }}
          />
          <Button type="button" onClick={addCert} variant="outline">
            <Plus className="mr-1 h-4 w-4" /> Adicionar
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ref.certifications.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma certificação adicionada.</p>
          ) : (
            ref.certifications.map((c) => (
              <Badge key={c} variant="outline" className="gap-1 border-referee/40 text-referee">
                {c}
                <button type="button" onClick={() => removeCert(c)} aria-label={`Remover ${c}`}>
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))
          )}
        </div>
      </Card>

      <Card className="space-y-4 border-border bg-card p-5">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-referee" />
          <h2 className="font-display text-lg uppercase tracking-wide">Disponibilidade</h2>
        </div>

        <div>
          <Label className="mb-2 block">Dias da semana</Label>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d) => {
              const on = ref.available_days.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleDay(d.id)}
                  className={cn(
                    "rounded-md border px-3 py-1.5 font-mono text-xs uppercase tracking-wider transition",
                    on
                      ? "border-referee bg-referee/15 text-referee"
                      : "border-border text-muted-foreground hover:border-referee/40",
                  )}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <Label className="mb-2 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" /> Horários (slots de 1h)
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {TIMES.map((t) => {
              const on = ref.available_times.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleTime(t)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 font-mono text-xs transition",
                    on
                      ? "border-referee bg-referee/15 text-referee"
                      : "border-border text-muted-foreground hover:border-referee/40",
                  )}
                >
                  {t}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Selecione os horários em que você aceita arbitrar.
          </p>
        </div>
      </Card>

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
        <Button onClick={save} disabled={saving || aiBusy} className="bg-gradient-referee text-referee-foreground shadow-glow-referee">
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Salvar perfil profissional
        </Button>
      </div>
    </div>
  );
}
