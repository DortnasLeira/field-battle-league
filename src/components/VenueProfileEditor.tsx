import { venueAmenities } from "@/lib/venueAmenities";
import { useState, type FormEvent } from "react";
import { Loader2, Save } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { CityCombobox } from "@/components/CityCombobox";
import { BioAssistant } from "@/components/BioAssistant";

export function VenueProfileEditor({
  venue,
  profileId,
  onSaved,
  onCancel,
}: {
  venue: Tables<"venues">;
  profileId: string;
  onSaved: (venue: Tables<"venues">) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({
    name: venue.name,
    city: venue.city ?? "",
    address: venue.address ?? "",
    phone: venue.phone ?? "",
    bio: venue.bio ?? "",
    latitude: venue.latitude?.toString() ?? "",
    longitude: venue.longitude?.toString() ?? "",
  });
  const [amenities, setAmenities] = useState(venue.amenities ?? []);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || aiBusy) return;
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
    const { data, error } = await supabase
      .from("venues")
      .update({
        name: form.name.trim(),
        city: form.city.trim() || null,
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        bio: form.bio.trim() || null,
        amenities,
        latitude,
        longitude,
      })
      .eq("id", venue.id)
      .eq("owner_user_id", venue.owner_user_id)
      .select("*")
      .single();
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Estabelecimento atualizado.");
    onSaved(data);
  };

  return (
    <Card className="border-border bg-card p-5">
      <form onSubmit={save} className="space-y-4">
        <h2 id="field-profile-editor-title" className="font-display text-xl uppercase tracking-wide">Editar perfil do estabelecimento</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="venue-name">Nome do estabelecimento *</Label>
            <Input id="venue-name" value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} />
          </div>
          <div>
            <Label htmlFor="venue-city">Cidade</Label>
            <CityCombobox id="venue-city" value={form.city} onChange={(v) => setForm((s) => ({ ...s, city: v }))} />
          </div>
          <div>
            <Label htmlFor="venue-phone">Telefone</Label>
            <Input id="venue-phone" value={form.phone} onChange={(e) => setForm((s) => ({ ...s, phone: e.target.value }))} placeholder="(11) 99999-0000" />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="venue-address">Endereço</Label>
            <Input id="venue-address" value={form.address} onChange={(e) => setForm((s) => ({ ...s, address: e.target.value }))} placeholder="Rua, número, bairro" />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="venue-bio">Descrição</Label>
            <Textarea
              id="venue-bio"
              rows={3}
              value={form.bio}
              onChange={(e) => setForm((s) => ({ ...s, bio: e.target.value }))}
              placeholder="Conte sobre a estrutura do complexo."
            />
            <BioAssistant profileId={profileId} name={form.name} city={form.city} bio={form.bio} onApply={(bio) => setForm((s) => ({ ...s, bio }))} onBusyChange={setAiBusy} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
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
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
          <Button type="submit" disabled={saving || aiBusy} className="bg-gradient-primary text-primary-foreground">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Salvar alterações
          </Button>
        </div>
      </form>
    </Card>
  );
}
