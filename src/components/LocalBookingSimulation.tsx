import { supabase } from "@/integrations/supabase/client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

const format = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const REFEREE_CENTS = 9000;

type Group = {
  id: string;
  status: "pending" | "confirmed" | "expired" | "cancelled";
  expires: number;
  refereeConfirmed: boolean;
  shares: { id: string; amount: number; paid: boolean }[];
};

async function bookingRequest(path: string, data?: object): Promise<Group> {
  const response = await fetch(
    "/__local_booking" + path,
    data && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
  );
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Não foi possível acessar a reserva de teste.");
  return result;
}

export function LocalBookingSimulation({
  price,
  fieldId,
  startsAt,
  durationMinutes,
  fieldName,
  venueName,
  playerId,
}: {
  price: number;
  fieldId: string;
  startsAt: string;
  durationMinutes: number;
  fieldName: string;
  venueName: string;
  playerId: string;
}) {
  const [referee, setReferee] = useState(false);
  const [referees, setReferees] = useState<{ referee_id: string; display_name: string }[]>([]);
  const [refereeId, setRefereeId] = useState("");
  useEffect(() => {
    if (!referee) return;
    let active = true;
    supabase
      .from("referees")
      .select("referee_id,display_name")
      .eq("active", true)
      .order("display_name")
      .then(({ data }) => {
        if (active) setReferees(data ?? []);
      });
    return () => {
      active = false;
    };
  }, [referee]);
  const [split, setSplit] = useState(true);
  const [players, setPlayers] = useState(14);
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const key = "peladapro:test-booking:" + playerId + ":" + fieldId + ":" + startsAt;
  const bookingId = group?.id;
  const refreshVersion = useRef(0);
  useEffect(() => {
    const id = bookingId ?? localStorage.getItem(key);
    if (!id || busy) return;
    let active = true;
    async function refresh() {
      try {
        const version = ++refreshVersion.current;
        const updated = await bookingRequest("/" + id);
        if (active && version === refreshVersion.current) setGroup(updated);
      } catch (cause) {
        if (active && !bookingId)
          setError(cause instanceof Error ? cause.message : "Falha ao recuperar a reserva.");
      }
    }
    if (!bookingId) void refresh();
    const timer = window.setInterval(refresh, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [key, bookingId, busy]);

  async function mutate(path: string, data: object) {
    refreshVersion.current++;
    setBusy(true);
    setError("");
    try {
      const updated = await bookingRequest(path, data);
      localStorage.setItem(key, updated.id);
      setGroup(updated);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao atualizar a reserva.");
    } finally {
      setBusy(false);
    }
  }

  const cents = Math.round(price * 100) + (referee ? REFEREE_CENTS : 0);
  const count = split ? players : 1;
  const base = Math.floor(cents / count);
  const remainder = cents % count;

  if (group) {
    const confirmed = group.status === "confirmed";
    const expired = group.status === "expired";
    const cancelled = group.status === "cancelled";
    const paidCount = group.shares.filter((share) => share.paid).length;
    return (
      <section aria-label="Pix de teste" className="space-y-3">
        <p role="status" className="font-semibold">
          {confirmed
            ? "Reserva de teste confirmada"
            : expired
              ? "Reserva de teste expirada"
              : cancelled
                ? "Reserva de teste cancelada"
                : "Aguardando pagamentos de teste"}
        </p>
        <p className="text-sm text-muted-foreground">
          {paidCount} de {group.shares.length} cotas pagas
          {group.refereeConfirmed ? " · contratação do árbitro de teste confirmada" : ""}.
          Referências de teste sem valor bancário.
        </p>
        {group.status === "pending" && (
          <p className="text-sm">
            Horário bloqueado até{" "}
            {new Date(group.expires).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            })}
            .
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <ul className="max-h-52 space-y-2 overflow-auto">
          {group.shares.map((share, index) => (
            <li
              key={share.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm"
            >
              <span>
                <strong>
                  {group.shares.length === 1 ? "Responsável" : `Jogador ${index + 1}`}
                </strong>{" "}
                · {format.format(share.amount / 100)}
                <br />
                <span className="text-xs text-muted-foreground">TESTE-{share.id}</span>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || share.paid || expired || cancelled}
                onClick={() => void mutate("/" + group.id + "/" + share.id, {})}
              >
                {share.paid ? "Pago no teste" : "Simular pagamento"}
              </Button>
            </li>
          ))}
        </ul>
        {(expired || cancelled) && (
          <Button
            variant="outline"
            onClick={() => {
              localStorage.removeItem(key);
              setGroup(null);
              setError("");
            }}
          >
            Tentar nova reserva
          </Button>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-3" aria-label="Reserva instantânea de teste">
      <p className="text-sm text-muted-foreground">
        Ambiente local. Os pagamentos e o árbitro de teste afetam apenas a agenda local.
      </p>
      <label className="flex items-center justify-between gap-2 rounded-xl border bg-surface p-3 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={referee}
            onChange={(event) => setReferee(event.target.checked)}
          />{" "}
          Adicionar árbitro certificado de teste
        </span>
        <span className="shrink-0 text-referee">+ {format.format(REFEREE_CENTS / 100)}</span>
      </label>
      {referee && (
        <label className="grid gap-1 text-sm font-semibold">
          Árbitro de teste
          <select
            aria-label="Árbitro de teste"
            value={refereeId}
            onChange={(event) => setRefereeId(event.target.value)}
            className="rounded-md border p-2"
          >
            <option value="">Selecione um árbitro</option>
            {referees.map((item) => (
              <option key={item.referee_id} value={item.referee_id}>
                {item.display_name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="space-y-3 rounded-xl bg-nav p-4 text-nav-foreground">
        <label className="flex items-center gap-2 font-semibold">
          <input
            type="checkbox"
            checked={split}
            onChange={(event) => setSplit(event.target.checked)}
          />{" "}
          Dividir racha via Pix de teste
        </label>
        {split && (
          <label className="grid gap-1 text-sm">
            Atletas ({players})
            <input
              type="range"
              min={6}
              max={22}
              value={players}
              onChange={(event) => setPlayers(Number(event.target.value))}
            />
          </label>
        )}
        <div className="flex flex-wrap justify-between gap-3 border-t border-white/20 pt-2">
          <span>
            Total <strong>{format.format(cents / 100)}</strong>
          </span>
          {split && (
            <span>
              Cota{" "}
              <strong>
                {format.format(base / 100)}
                {remainder > 0 && ` a ${format.format((base + 1) / 100)}`}
              </strong>
            </span>
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <Button
        className="w-full"
        disabled={busy || (referee && !refereeId)}
        onClick={() =>
          void mutate("/", {
            field: fieldId,
            startsAt,
            durationMinutes,
            fieldName,
            venueName,
            playerId,
            refereeId: referee ? refereeId : undefined,
            refereeName: referee
              ? referees.find((item) => item.referee_id === refereeId)?.display_name
              : undefined,
            count,
            priceCents: Math.round(price * 100),
            referee,
          })
        }
      >
        {busy ? "Processando…" : "Bloquear horário e gerar Pix de teste"}
      </Button>
    </section>
  );
}
