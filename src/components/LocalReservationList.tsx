import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type Entry = {
  id: string;
  fieldName: string | null;
  venueName: string | null;
  starts: number;
  duration: number;
  expires: number;
  total: number;
  count: number;
  paid: number;
  refereeName: string | null;
  status: "pending" | "confirmed" | "expired" | "cancelled";
};
const statuses = {
  pending: "Bloqueada",
  confirmed: "Confirmada",
  expired: "Expirada",
  cancelled: "Cancelada",
};
const clock = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function LocalReservationList({
  role,
  id,
}: {
  role: "player" | "owner" | "referee";
  id?: string;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [cancelId, setCancelId] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const local =
      import.meta.env.DEV && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    setEnabled(local);
    setEntries([]);
    if (!local || !id) return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch(
          "/__local_booking/" + role + "?id=" + encodeURIComponent(id!),
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("Não foi possível carregar a agenda local.");
        const data = await response.json();
        if (!controller.signal.aborted) {
          setEntries(data);
        }
      } catch {
        if (!controller.signal.aborted) setError("Não foi possível carregar a agenda local.");
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [id, role]);

  async function cancel(booking: string) {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/__local_booking/" + booking + "/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: id }),
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error);
      setEntries((rows) =>
        rows.map((row) => (row.id === booking ? { ...row, status: updated.status } : row)),
      );
      setCancelId(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao cancelar.");
    } finally {
      setSaving(false);
    }
  }

  if (!enabled || !id) return null;
  return (
    <section aria-label="Reservas de teste">
      <h2 className="mb-3 font-display text-xl">Reservas de teste</h2>
      {error && <p role="alert">{error}</p>}
      {!entries.length && (
        <p className="text-sm text-muted-foreground">Nenhuma reserva de teste neste painel.</p>
      )}
      <div className="grid gap-3">
        {entries.map((entry) => (
          <Card className="space-y-1 p-4" key={entry.id} data-reservation={entry.id}>
            <p className="font-semibold">{statuses[entry.status]} · Reserva de teste</p>
            <p>
              {[entry.venueName, entry.fieldName].filter(Boolean).join(" · ") || "Campo de teste"}
            </p>
            <p className="text-sm">
              {clock.format(new Date(entry.starts))} · {entry.duration} min ·{" "}
              {money.format((entry.total ?? 0) / 100)}
            </p>
            <p className="text-sm">
              {entry.paid} de {entry.count} cotas registradas
            </p>
            {entry.refereeName && <p className="text-sm">Árbitro de teste · {entry.refereeName}</p>}
            <p className="text-xs text-muted-foreground">
              Código {entry.id.slice(0, 8).toUpperCase()}
            </p>
            {role === "player" &&
              (entry.status === "pending" || entry.status === "confirmed") &&
              (cancelId === entry.id ? (
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={saving}
                    onClick={() => void cancel(entry.id)}
                  >
                    Confirmar cancelamento
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => setCancelId(undefined)}
                  >
                    Voltar
                  </Button>
                </div>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setCancelId(entry.id)}>
                  Cancelar reserva
                </Button>
              ))}
          </Card>
        ))}
      </div>
    </section>
  );
}
