import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

const formatTime = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

export function RefreshDataAction({ busy, disabled, updatedAt, onRefresh }: {
  busy: boolean;
  disabled?: boolean;
  updatedAt?: number;
  onRefresh: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button type="button" variant="outline" className="min-h-[38px] w-40 shrink-0" disabled={busy || disabled} onClick={onRefresh}>
        <RefreshCw aria-hidden="true" className={busy ? "motion-safe:animate-spin" : undefined} />
        {busy ? "Atualizando…" : "Atualizar dados"}
      </Button>
      <span role="status" className="text-xs text-muted-foreground">
        {busy ? "Sincronizando dados…" : updatedAt ? "Atualizado às " + formatTime.format(updatedAt) : ""}
      </span>
    </div>
  );
}
