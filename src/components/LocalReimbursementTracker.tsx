import { useState } from "react";
import { Button } from "@/components/ui/button";
import { recordLocalReimbursement, type LocalReimbursement } from "@/lib/localReimbursements";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function LocalReimbursementTracker({
  bookingId,
  playerId,
  items,
  editable,
  onChange,
}: {
  bookingId: string;
  playerId: string;
  items: LocalReimbursement[];
  editable: boolean;
  onChange: (items: LocalReimbursement[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const received = items.filter((item) => item.received);
  const outstanding = items.reduce((sum, item) => sum + (item.received ? 0 : item.amount), 0);

  async function update(item: LocalReimbursement) {
    setBusy(true);
    setError("");
    try {
      onChange(await recordLocalReimbursement(bookingId, playerId, item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível registrar o reembolso.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Reembolsos ao responsável" className="space-y-2 rounded-lg border p-3">
      <h3 className="font-semibold">Reembolsos ao responsável</h3>
      <p role="status" className="text-sm text-muted-foreground">
        {received.length} de {items.length} recebidos · {money.format(outstanding / 100)} pendentes
      </p>
      {!editable && (
        <p className="text-sm text-muted-foreground">Registro no momento do cancelamento.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <ul className="max-h-52 space-y-1 overflow-y-auto">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm"
          >
            <span>
              <strong>Jogador {item.position + 1}</strong> · {money.format(item.amount / 100)}
              {" · "}
              {item.received ? "Recebido" : "Pendente"}
            </span>
            {editable && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void update(item)}>
                {item.received ? "Desfazer recebimento" : "Marcar como recebido"}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
