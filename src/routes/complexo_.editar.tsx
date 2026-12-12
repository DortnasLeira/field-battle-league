import { venueAmenities } from "@/lib/venueAmenities";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, Building2, Loader2, Save } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useProtectedAccess } from "@/lib/useProtectedAccess";
import { RouteLoadingSkeleton } from "@/components/RouteLoadingSkeleton";
import { CityCombobox } from "@/components/CityCombobox";
import { BioAssistant } from "@/components/BioAssistant";

export const Route = createFileRoute("/complexo_/editar")({
  head: () => ({ meta: [
    { title: "Editar estabelecimento — PeladaPro" },
    { name: "description", content: "Atualize os dados do seu complexo esportivo e revise sua descrição com OpenAI." },
    { property: "og:title", content: "Editar estabelecimento — PeladaPro" },
    { property: "og:description", content: "Edite o nome, cidade, endereço e descrição do seu estabelecimento." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: EditVenuePage,
});

type Venue = {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  bio: string | null;
  amenities?: string[];
  latitude?: number | null;
  longitude?: number | null;
};

function EditVenuePage() {
  const access = useProtectedAccess("field", {
    redirectBack: "/perfil",
    deniedMessage: "Apenas contas Campo podem editar o estabelecimento.",
  });
  const { session, profiles } = useAuth();
  const navigate = useNavigate();
  const [venue, setVenue] = useState<Venue | null>(null);
  const [form, setForm] = useState({ name: "", city: "", address: "", phone: "", bio: "", latitude: "", longitude: "" });
  const [amenities, setAmenities] = useState<string[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => {
    if (access.status !== "ready") return;
    (async () => {
      if (!session?.user) return;
      const { data } = await supabase
        .from("venues" as never)
        .select("*")
        .eq("owner_user_id", session.user.id)
        .order("created_at")
        .limit(1)
        .maybeSingle();
      const v = (data as Venue | null) ?? null;
      setVenue(v);
      if (v) {
        setAmenities(v.amenities ?? []);
        setForm({
          name: v.name ?? "",
          city: v.city ?? "",
          address: v.address ?? "",
          phone: v.phone ?? "",
          bio: v.bio ?? "",
          latitude: v.latitude?.toString() ?? "",
          longitude: v.longitude?.toString() ?? "",
        });
      }
      setLoadingData(false);
    })();
  }, [access.status, session]);

  const save = async () => {
    if (!venue || saving || aiBusy) return;
    if (!form.name.trim()) {
      toast.error("Nome é obrigatório.");
      return;
    }
    const readCoordinate = (value: string) => value.trim() ? Number(value.trim().replace(",", ".")) : null;
    const latitude = readCoordinate(form.latitude);
    const longitude = readCoordinate(form.longitude);
    if ((latitude === null) !== (longitude === null) ||
      (latitude !== null && (!Number.isFinite(latitude) || Math.abs(latitude) > 90)) ||
      (longitude !== null && (!Number.isFinite(longitude) || Math.abs(longitude) > 180))) {
      toast.error("Informe latitude e longitude válidas ou deixe os dois campos vazios.");
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("venues" as never)
      .update({
        name: form.name.trim(),
        city: form.city.trim() || null,
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        bio: form.bio.trim() || null,
        amenities,
        latitude,
        longitude,
      } as never)
      .eq("id", venue.id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Estabelecimento atualizado.");
    navigate({ to: "/perfil" });
  };

  if (access.status === "loading") {
    return <RouteLoadingSkeleton label="Carregando estabelecimento" />;
  }

  if (loadingData) {
    return (
      <Card className="flex items-center justify-center p-10 text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando…
      </Card>
    );
  }

  if (!venue) {
    return (
      <Card className="space-y-3 p-10 text-center">
        <Building2 className="mx-auto h-8 w-8 text-muted-foreground" />
        <h2 className="font-display text-xl uppercase">Sem estabelecimento</h2>
        <p className="text-sm text-muted-foreground">Cadastre seu complexo no onboarding.</p>
        <Button onClick={() => navigate({ to: "/onboarding" })} className="bg-gradient-primary text-primary-foreground">
          Ir para o onboarding
        </Button>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/perfil"><ArrowLeft className="mr-1 h-4 w-4" /> Voltar</Link>
      </Button>

      <div>
        <div className="flex items-center gap-2 text-muted-foreground">
          <Building2 className="h-5 w-5 text-primary" />
          <span className="font-mono text-[10px] uppercase tracking-wider">Estabelecimento</span>
        </div>
        <h1 className="mt-1 font-display text-3xl uppercase tracking-wider">
          Editar <span className="text-gradient-primary">complexo</span>
        </h1>
      </div>

      <Card className="space-y-4 border-border bg-card p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label>Nome do estabelecimento *</Label>
            <Input value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} />
          </div>
          <div>
            <Label>Cidade</Label>
            <CityCombobox value={form.city} onChange={(v) => setForm((s) => ({ ...s, city: v }))} />
          </div>
          <div>
            <Label>Telefone</Label>
            <Input value={form.phone} onChange={(e) => setForm((s) => ({ ...s, phone: e.target.value }))} placeholder="(11) 99999-0000" />
          </div>
          <div className="sm:col-span-2">
            <Label>Endereço</Label>
            <Input value={form.address} onChange={(e) => setForm((s) => ({ ...s, address: e.target.value }))} placeholder="Rua, número, bairro" />
          </div>
          <div className="sm:col-span-2">
            <Label>Descrição</Label>
            <Textarea
              rows={3}
              value={form.bio}
              onChange={(e) => setForm((s) => ({ ...s, bio: e.target.value }))}
              placeholder="Conte sobre a estrutura do complexo."
            />
            {profiles.find((p) => p.type === "field") && (
              <BioAssistant profileId={profiles.find((p) => p.type === "field")?.id ?? ""} name={form.name} city={form.city} bio={form.bio} onApply={(bio) => setForm((s) => ({ ...s, bio }))} onBusyChange={setAiBusy} />
            )}
          </div>
        </div>
        <div className="flex justify-end">
          <fieldset className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
            <legend className="px-2 font-semibold">Localização pública da arena</legend>
            <p className="text-sm text-muted-foreground sm:col-span-2">Informe as coordenadas do endereço para a arena aparecer no filtro por distância.</p>
            <label>Latitude<Input inputMode="decimal" value={form.latitude} onChange={e => setForm(f => ({ ...f, latitude: e.target.value }))} /></label>
            <label>Longitude<Input inputMode="decimal" value={form.longitude} onChange={e => setForm(f => ({ ...f, longitude: e.target.value }))} /></label>
          </fieldset>
          <fieldset className="grid gap-2 rounded-xl border p-4">
            <legend className="px-2 font-semibold">Comodidades</legend>
            {venueAmenities.map(item => <label key={item} className="flex items-center gap-2">
              <input type="checkbox" checked={amenities.includes(item)} onChange={e => setAmenities(current => e.target.checked ? [...current, item] : current.filter(value => value !== item))} />
              {item}
            </label>)}
          </fieldset>
          <Button onClick={save} disabled={saving || aiBusy} className="bg-gradient-primary text-primary-foreground">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Salvar alterações
          </Button>
        </div>
      </Card>
    </div>
  );
}
