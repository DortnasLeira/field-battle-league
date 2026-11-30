import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { suggestBioFn } from "@/lib/bio.functions";
import { bioDraftSchema, bioEventSchema } from "@/lib/bio";

type Props = {
  profileId: string;
  name: string;
  city: string;
  bio: string;
  onApply: (text: string) => void;
  onBusyChange?: (busy: boolean) => void;
};

export function BioAssistant({ profileId, name, city, bio, onApply, onBusyChange }: Props) {
  const suggest = useServerFn(suggestBioFn);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [suggestion, setSuggestion] = useState("");
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");

  const generate = async () => {
    if (inFlight.current) return;
    const parsed = bioDraftSchema.safeParse({ profileId, name, city, bio });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Confira os dados do perfil.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setSuggestion("");
    setComplete(false);
    setError("");
    try {
      const response = await suggest({ data: parsed.data });
      if (!response.ok || !response.body) throw new Error("Não foi possível iniciar a sugestão. Sua bio foi preservada.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let doneReceived = false;
      const consume = (line: string) => {
        if (!line.trim()) return;
        const event = bioEventSchema.parse(JSON.parse(line));
        if (event.type === "delta") setSuggestion((text) => text + event.text);
        if (event.type === "done") doneReceived = true;
        if (event.type === "error") throw new Error(event.message);
      };
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buffer += decoder.decode(chunk.value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          lines.forEach(consume);
        }
        buffer += decoder.decode();
        consume(buffer);
        if (!doneReceived) throw new Error("A sugestão não foi concluída. Sua bio original foi preservada.");
        setComplete(true);
      } finally {
        reader.releaseLock();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível gerar a sugestão. Sua bio foi preservada.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  };

  return (
    <div data-testid="bio-assistant" className="space-y-3">
      <Button type="button" size="sm" variant="outline" onClick={generate} disabled={busy} className="gap-2 border-primary/40 text-primary">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {busy ? "Gerando sugestão…" : bio.trim() ? "Melhorar bio com IA" : "Criar bio com IA"}
      </Button>
      {error && <p role="alert" data-testid="bio-error" className="text-sm text-destructive">{error}</p>}
      {(busy || suggestion) && (
        <div className="space-y-2 border-l-2 border-primary pl-3">
          <label htmlFor={`bio-suggestion-${profileId}`} className="text-xs font-semibold uppercase text-muted-foreground">Sugestão · OpenAI</label>
          <Textarea id={`bio-suggestion-${profileId}`} data-testid="bio-suggestion" value={suggestion} onChange={(e) => setSuggestion(e.target.value)} readOnly={busy || !complete} rows={4} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => { onApply(suggestion.trim()); setSuggestion(""); setComplete(false); }} disabled={!complete || busy || !suggestion.trim()} className="gap-1.5">
              <Check className="h-4 w-4" /> Usar sugestão
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setSuggestion(""); setComplete(false); setError(""); }} className="gap-1.5">
              <X className="h-4 w-4" /> Descartar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}